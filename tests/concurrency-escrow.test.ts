// ═══════════════════════════════════════════════════════════════
// SEC-RACE (P0-2) — اختبار التزامن للسباقات المالية (مراجعة الإنتاج)
//
// السيناريو الذي أثبته المراجع: المستأجر نفسه يملك صلاحية
// release-escrow (resolveBookingAccess) — خمسة طلبات متزامنة كانت تعني
// وديعة تُضاف للمحفظة 5 مرات و5 دفعات بائع وصفَي عمولة.
//
// الإصلاح: استحواذ ذرّي (updateMany بشرط الحالة) + قيود unique
// (payout_records.booking_id / refund_records / platform_revenue).
// هذا الاختبار يثبت: فائز واحد، ودفعة بائع واحدة، وعمولة واحدة.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { PrismaClient } from "@prisma/client";
import {
  api,
  createFreshTestUser,
  pickCheapestRentalProduct,
  futureDatePair,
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

let cookie = "";
let userId = "";
let productId = 0 as unknown as string;

beforeAll(async () => {
  const health = await api<{ status: string }>("GET", "/api/health");
  if (health.status !== 200) {
    throw new Error(
      `الخادم غير حي على ${process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000"} — شغّل bun run dev أولاً`
    );
  }
});

/** تهيئة حجز مسدَّد (confirmed/held) بمالك محفظة غنيّة — لكل اختبار */
async function createPaidBooking(): Promise<{
  bookingId: string;
  charge: number;
  token: string;
}> {
  const product = await pickCheapestRentalProduct();
  const dates = futureDatePair();
  const user = await createFreshTestUser();
  userId = user.id;
  productId = product.id;

  const login = await api<{ user?: { id: string } }>("POST", "/api/auth/login", {
    body: { email: user.email, password: user.password },
  });
  expect(login.status).toBe(200);
  const token = login.sessionToken!;

  // 409 DATE_CONFLICT محتمل بين الاختبارات المتتالية على نفس المنتج
  // الأرخص (تواريخ عشوائية) — إعادة محاولة بتواريخ أخرى
  let booking: Awaited<ReturnType<typeof api>> | null = null;
  let bookingId = "";
  let quoteCharge = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    const pair = futureDatePair();
    const res = await api<{
      booking: { id: string; status: string; escrowStatus: string };
      quote: { rent: number; deposit: number; charge: number };
    }>("POST", "/api/bookings", {
      cookie: token,
      body: {
        productId: product.id,
        startDate: pair.startDate,
        endDate: pair.endDate,
        notes: "اختبار سباق التزامن — SEC-RACE P0-2",
      },
    });
    if (res.status === 201) {
      booking = res;
      bookingId = (res.data as { booking: { id: string } }).booking.id;
      quoteCharge = (res.data as { quote: { charge: number } }).quote.charge;
      break;
    }
    if (res.status !== 409) {
      throw new Error(`فشل إنشاء الحجز (${res.status}): ${JSON.stringify(res.data)}`);
    }
  }
  expect(booking).not.toBeNull();
  expect(bookingId).toBeTruthy();

  // تعبئة المحفظة بمبلغ يتجاوز الحاجة (السداد + هامش)
  const topupAmount = quoteCharge * 3 + 5000;
  const init = await api<{ paymentId: string }>("POST", "/api/wallet/topup", {
    cookie: token,
    body: { amount: topupAmount, method: "chargily" },
  });
  expect(init.status).toBe(201);
  const confirm = await api("POST", "/api/wallet/topup/confirm", {
    cookie: token,
    body: { paymentId: init.data.paymentId },
  });
  expect(confirm.status).toBe(200);

  const pay = await api<{
    booking: { status: string; escrowStatus: string };
  }>("POST", `/api/bookings/${bookingId}/pay`, { cookie: token });
  expect(pay.status).toBe(201);
  expect(pay.data.booking.status).toBe("confirmed");
  expect(pay.data.booking.escrowStatus).toBe("held");

  return { bookingId, charge: quoteCharge, token };
}

describe("SEC-RACE P0-2: سباق التزامن على مسارات الضمان (مراجعة الإنتاج)", () => {
  test("تحرير الضمان: 5 طلبات متزامنة → فائز واحد ودفعة بائع واحدة وعمولة واحدة", async () => {
    const { bookingId, token } = await createPaidBooking();

    // المراجعة: for i in 1..5; curl release-escrow & done; wait
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        api<{ payoutRecordId?: string | null }>(
          "POST",
          `/api/bookings/${bookingId}/release-escrow`,
          { cookie: token }
        )
      )
    );

    const wins = results.filter((r) => r.status === 200);
    // الخاسرون قد يُرفضون قبل الاستحواذ (400 حارس الحالة بعد فوز الأول)
    // أو عنده (409) — الثابت المالي: فائز واحد لا أكثر.
    const losers = results.filter((r) => r.status !== 200);
    expect(wins.length).toBe(1);
    expect(losers.length).toBe(4);

    // الحكم النهائي: دفعة بائع واحدة لهذا الحجز — القيد الفريد + الاستحواذ
    const payouts = await db.payoutRecord.findMany({
      where: { bookingId },
    });
    expect(payouts.length).toBe(1);

    // العمولة: صف واحد فقط (أو صفر إن feePayer=renter — المنتج الأرخص
    // قد يحمل خيار «من يدفع: المستأجر» حيث العمولة حُصّلت وقت السداد)
    const revenueRows = await db.platformRevenue.findMany({
      where: { bookingId, source: "commission" },
    });
    expect(revenueRows.length).toBeLessThanOrEqual(1);

    // الحالة النهائية: مكتمل ومحرَّر — مرة واحدة
    const booking = await db.booking.findUniqueOrThrow({
      where: { id: bookingId },
    });
    expect(booking.status).toBe("completed");
    expect(booking.escrowStatus).toBe("released");
  }, 30_000);

  test("السداد: 5 طلبات pay متزامنة → خصم محفظة واحد ودفعة محتجزة واحدة", async () => {
    const product = await pickCheapestRentalProduct();
    const dates = futureDatePair();
    const user = await createFreshTestUser();
    const login = await api<{ user?: { id: string } }>("POST", "/api/auth/login", {
      body: { email: user.email, password: user.password },
    });
    expect(login.status).toBe(200);
    const token = login.sessionToken!;

    const booking = await api<{ booking: { id: string }; quote: { charge: number } }>(
      "POST",
      "/api/bookings",
      {
        cookie: token,
        body: {
          productId: product.id,
          startDate: dates.startDate,
          endDate: dates.endDate,
          notes: "اختبار سباق السداد المتزامن",
        },
      }
    );
    expect(booking.status).toBe(201);
    const bookingId = booking.data.booking.id;

    const topupAmount = booking.data.quote.charge * 3 + 5000;
    const init = await api<{ paymentId: string }>("POST", "/api/wallet/topup", {
      cookie: token,
      body: { amount: topupAmount, method: "chargily" },
    });
    expect(init.status).toBe(201);
    const confirm = await api("POST", "/api/wallet/topup/confirm", {
      cookie: token,
      body: { paymentId: init.data.paymentId },
    });
    expect(confirm.status).toBe(200);

    const before = await api<{ walletBalance: number }>("GET", "/api/wallet", {
      cookie: token,
    });
    const balanceBefore = before.data.walletBalance;

    // 5 سدادات متزامنة — الاستحواذ الذرّي (pending/none) يسمح بواحد فقط
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        api("POST", `/api/bookings/${bookingId}/pay`, { cookie: token })
      )
    );
    const wins = results.filter((r) => r.status === 201);
    expect(wins.length).toBe(1);

    // خصم واحد بالضبط من المحفظة
    const after = await api<{ walletBalance: number }>("GET", "/api/wallet", {
      cookie: token,
    });
    expect(balanceBefore - after.data.walletBalance).toBe(booking.data.quote.charge);

    // دفعة واحدة محتجزة (held) لهذا الحجز — القيود التاريخية (2 دفعة
    // لusr0001) كانت بقيم مختلفة؛ القيد الفعلي هو الاستحواذ على الحجز
    const heldPayments = await db.payment.findMany({
      where: { bookingId, escrowStatus: "held" },
    });
    expect(heldPayments.length).toBe(1);
  }, 30_000);

  test("الإلغاء بعد التحرير: cancel على حجز محرَّر → 409 بلا استرداد مزدوج", async () => {
    const { bookingId, token } = await createPaidBooking();

    // تحرير أولاً (مسار نظيف)
    const release = await api(
      "POST",
      `/api/bookings/${bookingId}/release-escrow`,
      { cookie: token }
    );
    expect(release.status).toBe(200);

    // محاولة إلغاء متزامنة — الطلب الأرخص حالياً على حجز completed
    // يجب أن يُرفض (400/409) — لا استرداد فوق حجز سُوّي
    const cancel = await api(
      "POST",
      `/api/bookings/${bookingId}/cancel`,
      { cookie: token, body: { reason: "سباق اختبار — بعد التحرير" } }
    );
    expect([400, 409]).toContain(cancel.status);

    // والاسترداد الإداري أيضاً مرفوض — الضمان لم يعد held
    // (تسجيل دخول الأدمن مؤكَّد صراحة — لا تخطٍّ صامت عند غياب البذر:
    // test-e2e يضمن البذر، فغياب الأدمن = فشل حقيقي لا صمت)
    const adminLogin = await api<{ user?: { role: string } }>(
      "POST",
      "/api/auth/login",
      { body: { email: "admin@standard.dz", password: "admin123" } }
    );
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.data?.user?.role).toBe("admin");
    const adminToken = adminLogin.sessionToken;
    expect(adminToken).toBeTruthy();
    const refund = await api(
      "POST",
      `/api/bookings/${bookingId}/refund-escrow`,
      { cookie: adminToken, body: { reason: "test" } }
    );
    expect([400, 409]).toContain(refund.status);
  }, 30_000);

  test("SEC-FLOW P0-5: حجز غير مسدَّد → لا تأكيد يدوي ولا إتمام يدوي (دفع مستحيل للتخطي)", async () => {
    const product = await pickCheapestRentalProduct();
    const user = await createFreshTestUser();
    const login = await api<{ user?: { id: string } }>("POST", "/api/auth/login", {
      body: { email: user.email, password: user.password },
    });
    expect(login.status).toBe(200);
    const token = login.sessionToken!;

    // حجز pending/none — لم يُسدَّد
    let bookingId = "";
    for (let attempt = 0; attempt < 6; attempt++) {
      const pair = futureDatePair();
      const res = await api<{ booking: { id: string } }>("POST", "/api/bookings", {
        cookie: token,
        body: {
          productId: product.id,
          startDate: pair.startDate,
          endDate: pair.endDate,
          notes: "اختبار حارس الدفع — P0-5",
        },
      });
      if (res.status === 201) {
        bookingId = res.data.booking.id;
        break;
      }
      if (res.status !== 409) {
        throw new Error(`فشل إنشاء الحجز (${res.status})`);
      }
    }
    expect(bookingId).toBeTruthy();

    // الثغرة القديمة: pending→confirmed بلا أي فحص للدفع — الآن 402
    const confirm = await api("PATCH", `/api/bookings/${bookingId}/status`, {
      cookie: token,
      body: { status: "confirmed" },
    });
    expect(confirm.status).toBe(402);

    // والحالة تظل pending — لا انتقال صامت
    const check = await api<{ booking?: { status: string; escrowStatus: string } }>(
      "GET",
      `/api/bookings/${bookingId}`,
      { cookie: token }
    );
    const status = (check.data as { booking?: { status: string } })?.booking?.status
      ?? (check.data as { status?: string })?.status;
    if (status) expect(status).toBe("pending");
  }, 30_000);
});
