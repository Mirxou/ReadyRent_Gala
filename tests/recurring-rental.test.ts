// ═══════════════════════════════════════════════════════════════
// STANDARD — اختبار الكراء المتكرر + محاسبة المورّد (RECURRING-V1)
// درس PayRent (التحصيل الدوري منتج بحد ذاته) + درس DoorLoop (عمق B2B
// محاسبي). يضرب الخادم الحي على :3000 بنفس عقد الواجهة — بلا محاكاة:
// حجز متكرر أسبوعي 3 دورات → سداد الدورة الأولى → تجديد بسداد فوري →
// حارس الازدواج 409 → غير المتكرر 400 → غير المالك 403 → تحرير ضمان →
// تقرير محاسبة المورّد بأرقام مطابقة لمعادلة التحرير حرفياً.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import {
  api,
  createFreshTestUser,
  BASE_URL,
  cleanupTestUserData,
} from "./helpers";

afterAll(async () => {
  await cleanupTestUserData();
});

// TEST-DB-OVERRIDE (CI-FIX): نفس تعليق helpers — datasourceUrl صريح
// يتجاوز schemaEnvPath/.env لضرب القاعدة نفسها التي يضربها الخادم.
const db = new PrismaClient(
  process.env.TEST_DATABASE_URL
    ? { datasourceUrl: process.env.TEST_DATABASE_URL }
    : undefined
);

// إعداد مستقل: بائع اختبار بمنتج سعره حتمي + فئة موجودة
const PRICE_PER_DAY = 1000;
const DEPOSIT = 5000;
const COMMISSION = 10; // نسبة البائع
const CYCLE = 7; // أسبوعي
const CYCLE_PRICE = PRICE_PER_DAY * CYCLE; // 7000

let cookieRenter = "";
let cookieVendor = "";
let renterId = "";
let vendorUserId = "";
let productId = "";
let startDate = "";
let firstBookingId = "";

// تواريخ بعيدة فريدة (2029) — خارج كل نطاقات الجلسات الأخرى
function uniqueFutureDate(): string {
  const offset = Math.floor(Math.random() * 200) + 100;
  const d = new Date(Date.UTC(2029, 0, 1) + offset * 86_400_000);
  return d.toISOString().slice(0, 10);
}
function datePlus(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function topupWallet(cookie: string, amount: number): Promise<number> {
  const init = await api<{ paymentId: string }>("POST", "/api/wallet/topup", {
    cookie,
    body: { amount },
  });
  expect(init.status).toBe(201);
  const confirm = await api<{ walletBalance: number }>(
    "POST",
    "/api/wallet/topup/confirm",
    { cookie, body: { paymentId: init.data.paymentId } }
  );
  expect(confirm.status).toBe(200);
  return confirm.data.walletBalance;
}

beforeAll(async () => {
  const health = await api<{ status: string }>("GET", "/api/health");
  if (health.status !== 200) {
    throw new Error(`الخادم غير حي على ${BASE_URL} — شغّل bun run dev أولاً`);
  }

  // ── بائع محترف مستقل (اختبار محاسبة حتمي لا يتأثر ببيانات أخرى) ──
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const vendorUser = await db.user.create({
    data: {
      email: `vendor-${stamp}@standard.dz`,
      passwordHash: await bcrypt.hash("Recurring#2026", 10),
      username: `vendor_${stamp}`.slice(0, 30),
      role: "vendor",
    },
  });
  vendorUserId = vendorUser.id;
  const category = await db.category.findFirst();
  if (!category) throw new Error("لا فئات في القاعدة — لا يمكن إنشاء منتج");
  const vendor = await db.vendor.create({
    data: {
      name: `متجر التكرار ${stamp}`,
      nameAr: `متجر التكرار ${stamp}`,
      commissionRate: COMMISSION,
      userId: vendorUser.id,
    },
  });
  const product = await db.product.create({
    data: {
      name: "خيمة اختبار التكرار",
      nameAr: "خيمة اختبار التكرار",
      slug: `recurring-${stamp}`,
      pricePerDay: PRICE_PER_DAY,
      depositAmount: DEPOSIT,
      listingType: "rental",
      isAvailable: true,
      categoryId: category.id,
      vendorId: vendor.id,
    },
  });
  productId = product.id;

  // جلسة البائع
  const vLogin = await api("POST", "/api/auth/login", {
    body: { email: vendorUser.email, password: "Recurring#2026" },
  });
  if (vLogin.status !== 200 || !vLogin.sessionToken) {
    throw new Error(`فشل تهيئة جلسة البائع (${vLogin.status})`);
  }
  cookieVendor = vLogin.sessionToken;

  // المستأجر + تعبئة تكفي 3 دورات (كراء + وديعة لكل دورة)
  const renter = await createFreshTestUser();
  renterId = renter.id;
  const rLogin = await api("POST", "/api/auth/login", {
    body: { email: renter.email, password: renter.password },
  });
  if (rLogin.status !== 200 || !rLogin.sessionToken) {
    throw new Error(`فشل تهيئة جلسة المستأجر (${rLogin.status})`);
  }
  cookieRenter = rLogin.sessionToken;
  await topupWallet(cookieRenter, (CYCLE_PRICE + DEPOSIT) * 3 + 1000);

  startDate = uniqueFutureDate();
});

describe("الكراء المتكرر (درس PayRent): حجز → سداد → تجديد → حراس", () => {
  test("الإنشاء: أسبوعي × 3 دورات → quote حتمي (الدورة 7000 / المتوقع 21000)", async () => {
    // تاريخ نهاية متلاعب به عمداً — الخادم يجب أن يتجاهله (مصدر الحقيقة)
    const r = await api<{
      booking: { id: string; status: string; escrowStatus: string };
      quote: {
        days: number;
        cyclePrice: number;
        projectedRental: number;
        recurrence: string;
        cycles: number;
        charge: number;
      };
    }>("POST", "/api/bookings", {
      cookie: cookieRenter,
      body: {
        productId,
        startDate,
        endDate: datePlus(startDate, 999), // متلاعب — يجب أن يُشتق 7 أيام
        recurrence: "weekly",
        cycles: 3,
        autoRenew: true,
        feePayer: "vendor",
      },
    });
    expect(r.status).toBe(201);
    firstBookingId = r.data.booking.id;
    expect(r.data.booking.status).toBe("pending");
    expect(r.data.quote.recurrence).toBe("weekly");
    expect(r.data.quote.cycles).toBe(3);
    expect(r.data.quote.days).toBe(CYCLE); // 7 لا 999
    expect(r.data.quote.cyclePrice).toBe(CYCLE_PRICE);
    expect(r.data.quote.projectedRental).toBe(CYCLE_PRICE * 3);
    expect(r.data.quote.charge).toBe(CYCLE_PRICE + DEPOSIT);
  });

  test("القائمة: GET bookings يكشف حقول التكرار (دورات متبقية = 2)", async () => {
    const r = await api<{
      bookings: {
        id: string;
        recurrence?: string;
        renewalsLeft?: number;
        cyclePrice?: number;
        autoRenew?: boolean;
        hasRenewalChild?: boolean;
      }[];
    }>("GET", "/api/bookings", { cookie: cookieRenter });
    expect(r.status).toBe(200);
    const b = r.data.bookings.find((x) => x.id === firstBookingId);
    expect(b).toBeDefined();
    expect(b!.recurrence).toBe("weekly");
    expect(b!.renewalsLeft).toBe(2);
    expect(b!.cyclePrice).toBe(CYCLE_PRICE);
    expect(b!.autoRenew).toBe(true);
    expect(b!.hasRenewalChild).toBe(false);
  });

  let walletAfterPay = 0;
  test("السداد: الدورة الأولى من المحفظة → confirmed/held", async () => {
    const r = await api<{ booking: { status: string; escrowStatus: string }; walletBalance: number }>(
      "POST",
      `/api/bookings/${firstBookingId}/pay`,
      { cookie: cookieRenter }
    );
    expect(r.status).toBe(201);
    expect(r.data.booking.status).toBe("confirmed");
    expect(r.data.booking.escrowStatus).toBe("held");
    walletAfterPay = r.data.walletBalance;
  });

  test("التجديد: chargeNow → دورة تالية confirmed/held + خصم دقيق من المحفظة", async () => {
    const r = await api<{
      renewal: {
        id: string;
        startDate: string;
        endDate: string;
        cyclePrice: number;
        status: string;
        escrowStatus: string;
        renewalsLeft: number;
      };
      payment: { ok: boolean; walletBalance: number } | null;
      needsPayment: boolean;
    }>("POST", `/api/bookings/${firstBookingId}/renew`, {
      cookie: cookieRenter,
      body: { chargeNow: true },
    });
    expect(r.status).toBe(200);
    expect(r.data.renewal.cyclePrice).toBe(CYCLE_PRICE);
    expect(r.data.renewal.startDate).toBe(datePlus(startDate, CYCLE));
    expect(r.data.renewal.endDate).toBe(datePlus(startDate, CYCLE * 2));
    expect(r.data.renewal.status).toBe("confirmed");
    expect(r.data.renewal.escrowStatus).toBe("held");
    expect(r.data.renewal.renewalsLeft).toBe(1); // 2 - 1
    expect(r.data.payment?.ok).toBe(true);
    expect(r.data.needsPayment).toBe(false);
    // الخصم = كراء الدورة + الوديعة (feePayer=vendor → لا حصة مستأجر)
    expect(r.data.payment!.walletBalance).toBe(walletAfterPay - (CYCLE_PRICE + DEPOSIT));
  });

  test("حارس الازدواج: تجديد ثانٍ لنفس الحجز → 409 RENEWAL_EXISTS", async () => {
    const r = await api<{ code?: string }>("POST", `/api/bookings/${firstBookingId}/renew`, {
      cookie: cookieRenter,
      body: { chargeNow: true },
    });
    expect(r.status).toBe(409);
    expect(r.data.code).toBe("RENEWAL_EXISTS");
  });

  test("غير المتكرر: حجز عادي ثم تجديده → 400 RECURRENCE_REQUIRED", async () => {
    const create = await api<{ booking: { id: string } }>("POST", "/api/bookings", {
      cookie: cookieRenter,
      body: {
        productId,
        startDate: datePlus(startDate, 100),
        endDate: datePlus(startDate, 103),
      },
    });
    expect(create.status).toBe(201);
    const r = await api<{ code?: string }>(
      "POST",
      `/api/bookings/${create.data.booking.id}/renew`,
      { cookie: cookieRenter, body: { chargeNow: false } }
    );
    expect(r.status).toBe(400);
    expect(r.data.code).toBe("RECURRENCE_REQUIRED");
  });

  test("غير المالك: مستأجر آخر يجدد حجز غيره → 403", async () => {
    const stranger = await createFreshTestUser();
    const login = await api("POST", "/api/auth/login", {
      body: { email: stranger.email, password: stranger.password },
    });
    expect(login.status).toBe(200);
    const r = await api("POST", `/api/bookings/${firstBookingId}/renew`, {
      cookie: login.sessionToken,
      body: { chargeNow: false },
    });
    expect(r.status).toBe(403);
  });

  test("التحرير: ضمان الدورة الأولى → completed + وديعة تعود للمحفظة", async () => {
    const r = await api<{ booking: { status: string; escrowStatus: string } }>(
      "POST",
      `/api/bookings/${firstBookingId}/release-escrow`,
      { cookie: cookieRenter }
    );
    expect(r.status).toBe(200);
    expect(r.data.booking.status).toBe("completed");
    expect(r.data.booking.escrowStatus).toBe("released");
  });
});

describe("محاسبة المورّد (درس DoorLoop): تقرير الأرباح الحتمي", () => {
  test("التقرير: صافي البائع = إجمالي − عمولة حسب معادلة التحرير حرفياً", async () => {
    const r = await api<{
      vendor: { commissionRate: number };
      summary: {
        completedOrders: number;
        grossRevenue: number;
        netRevenue: number;
        commissionPaid: number;
        escrowHeldNow: number;
        recurringActiveCount: number;
      };
      monthly: { month: string; orders: number; gross: number; net: number }[];
      topProducts: { name: string; orders: number; net: number }[];
      recentOrders: {
        id: string;
        gross: number;
        commission: number;
        net: number;
        recurrence: string;
      }[];
    }>("GET", "/api/vendors/accounting/report", { cookie: cookieVendor });
    expect(r.status).toBe(200);

    // طلب واحد مكتمل فقط (الدورة الأولى) — الحتمية من عزل متجر الاختبار
    expect(r.data.summary.completedOrders).toBe(1);
    expect(r.data.vendor.commissionRate).toBe(COMMISSION);

    // معادلة التحرير: full = round(gross × rate/100)؛ feePayer=vendor
    // → vendorSide = full؛ net = gross − full
    const full = Math.round((CYCLE_PRICE * COMMISSION) / 100); // 700
    expect(r.data.summary.grossRevenue).toBe(CYCLE_PRICE);
    expect(r.data.summary.commissionPaid).toBe(full);
    expect(r.data.summary.netRevenue).toBe(CYCLE_PRICE - full); // 6300

    // الدورة الثانية ما تزال محتجزة (ضمان جارٍ) ولم تُحرر
    expect(r.data.summary.escrowHeldNow).toBe(CYCLE_PRICE);

    // كراء متكرر جارٍ واحد (الدورة الثانية confirmed) بوبيل متبقٍ 1
    expect(r.data.summary.recurringActiveCount).toBe(1);

    // الأقسام البنيوية
    expect(r.data.monthly.length).toBe(12);
    expect(r.data.topProducts.length).toBeGreaterThanOrEqual(1);
    expect(r.data.topProducts[0].net).toBe(CYCLE_PRICE - full);
    expect(r.data.recentOrders.length).toBe(1);
    expect(r.data.recentOrders[0].recurrence).toBe("weekly");
    expect(r.data.recentOrders[0].net).toBe(CYCLE_PRICE - full);
  });

  test("التقرير: زائر بلا دور بائع → 403", async () => {
    const r = await api("GET", "/api/vendors/accounting/report", {
      cookie: cookieRenter,
    });
    expect(r.status).toBe(403);
  });

  test("التقرير: بلا جلسة → 401", async () => {
    const r = await api("GET", "/api/vendors/accounting/report");
    expect(r.status).toBe(401);
  });
});
