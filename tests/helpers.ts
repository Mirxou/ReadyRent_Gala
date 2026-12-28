// ═══════════════════════════════════════════════════════════════
// STANDARD — أدوات اختبار المسار الذهبي (API-level E2E)
// تضرب الخادم الحي على :3000 بالعقد الحقيقي نفسه — لا محاكاة ولا
// stubs: قاعدة بيانات حقيقية، جلسات حقيقية، ضمان حقيقي.
// تشغيل: bun test tests/  (الخادم يجب أن يكون حياً: bun run dev)
// ═══════════════════════════════════════════════════════════════
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

export const BASE_URL = process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000";

/** Prisma مستقل عن خادم التطبيق (بلا سجلات query) — للمهيّئ فقط.
 * TEST-DB-OVERRIDE (CI-FIX): عميل Prisma يحلّ env() عبر schemaEnvPath
 * (.env المولّد نسبياً) وقيمته تغلب متغير العملية — في بيئة فيها .env
 * محلي (لا CI) ينحرف هذا العميل إلى قاعدة التطوير رغم DATABASE_URL.
 * TEST_DATABASE_URL يتجاوز كل شيء صراحةً فتضرب الاختبارات القاعدة نفسها
 * التي يضربها الخادم المُختبر. */
const setupDb = new PrismaClient(
  process.env.TEST_DATABASE_URL
    ? { datasourceUrl: process.env.TEST_DATABASE_URL }
    : undefined
);

export interface ApiResult<T = Record<string, unknown>> {
  status: number;
  data: T;
  /** توكن جلسة sr_session المُستخرج من كوكي الاستجابة (إن وُجد) */
  sessionToken?: string;
}

/** عميل API مصغّر — يدير كوكي الجلسة يدوياً (HttpOnly لا يُدار آلياً). */
export async function api<T = Record<string, unknown>>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  opts: { body?: unknown; cookie?: string; headers?: Record<string, string> } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    // تجاوز مُحدِّد المعدل لطلبات الاختبار فقط (TEST-RL-BYPASS):
    // يمنع تقلب 429 عند الجولات المتتالية — الخادم يرفضه في الإنتاج
    "x-rl-bypass": process.env.RATE_LIMIT_BYPASS_SECRET ?? "local-test-bypass",
  };
  if (opts.cookie) headers.cookie = `sr_session=${opts.cookie}`;
  if (opts.headers) Object.assign(headers, opts.headers);

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  let sessionToken: string | undefined;
  const cookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie") ?? ""];
  for (const c of cookies) {
    const m = c.match(/sr_session=([^;]+)/);
    if (m) sessionToken = m[1];
  }

  return { status: res.status, data: data as T, sessionToken };
}

/**
 * إنشاء مستخدم اختبار فريد مباشرة عبر Prisma — نتجاوز API التسجيل
 * عمداً: حدّه 3/ساعة/IP سيستنزفه تكرار الجلسات، والهدف اختبار
 * المسار الذهبي لا مانح التسجيل.
 */
export async function createFreshTestUser(): Promise<{
  id: string;
  email: string;
  password: string;
}> {
  const stamp =
    Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const email = `golden-${stamp}@standard.dz`;
  const password = "GoldenPath#2026";
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await setupDb.user.create({
    data: {
      email,
      passwordHash,
      username: `golden_${stamp}`.slice(0, 30),
      role: "customer",
      // KYC مفعّل (15-KYC-KYB): المسارات المالية (حجز/تعبئة/سحب) مسوّرة
      // بـ isVerified — مستخدم الاختبار يُولد موثّقاً مباشرة لأن هذه
      // الاختبارات تستهدف المسار الذهبي المالي، لا مسار التوثيق نفسه
      // (مسار التوثيق VLM/تصويت مُختبر حياً في commit 2668464).
      isVerified: true,
    },
  });
  return { id: user.id, email, password };
}

export interface RentalProduct {
  id: string;
  nameAr: string;
  pricePerDay: number;
  depositAmount: number | null;
}

/** أرخص منتج كراء متاح له بائع — كائن سداد حقيقي بمحاسبة كاملة. */
export async function pickCheapestRentalProduct(): Promise<RentalProduct> {
  const res = await api<{
    products: (RentalProduct & { isAvailable: boolean; vendor: unknown })[];
  }>("GET", "/api/catalog?type=rental");
  if (res.status !== 200 || !Array.isArray(res.data?.products)) {
    throw new Error(`فشل جلب الكتالوج (${res.status})`);
  }
  const eligible = res.data.products
    .filter((p) => p.isAvailable && p.pricePerDay > 0 && p.vendor)
    .sort((a, b) => a.pricePerDay - b.pricePerDay);
  if (eligible.length === 0) {
    throw new Error("لا منتجات كراء متاحة للاختبار (متاح + سعر + بائع)");
  }
  return eligible[0];
}

/**
 * زوج تواريخ مستقبلي فريد لكل جلسة (2028) — يمنع تعارض بقايا
 * جلسات فاشلة سابقة على نفس المنتج (حجز confirmed غير محرر).
 */
let pairCursor = Math.floor(Math.random() * 1800); // بداية عشوائية داخل نافذة واسعة
export function futureDatePair(): { startDate: string; endDate: string } {
  // مؤشر تزايدّي فريد داخل العملية فوق نافذة ~5.5 سنوات — لا تصادم
  // بين ملفات الاختبار ولا مع بقايا الجولات السابقة (النافذة الضيقة
  // كانت تُشبع تدريجياً بحجوزات الجولات الفاشلة → تعارض تواريخ).
  pairCursor += 1;
  const dayOffset = pairCursor;
  const start = new Date(Date.UTC(2028, 0, 1) + dayOffset * 86_400_000);
  const end = new Date(start.getTime() + 86_400_000);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { startDate: iso(start), endDate: iso(end) };
}

/* ═══════════════════════════════════════════════════════════════
 * تنظيف ذوات الجولة (درس Session 10): 60 منتجاً + 60 متجراً + 478
 * مستخدماً تسربت للكتالوج الحي قبل هذا الإصلاح — كل ملف يولّد بيانات
 * يستدعي cleanupTestUserData() في afterAll فيُمحى ما أنشأته جولاته.
 * الحذف بترتيب الأبناء أولاً — نفس الترتيب المُتحقق منه SQLياً.
 * ═══════════════════════════════════════════════════════════════ */
export async function cleanupTestUserData(): Promise<void> {
  // 1) منتجات بقايا التكرار (slug متفرّد لكل جولة) — قبل متاجرها
  const prods = await setupDb.product.findMany({
    where: { slug: { startsWith: "recurring-" } },
    select: { id: true },
  });
  for (const p of prods) {
    await setupDb.product.delete({ where: { id: p.id } }).catch(() => {});
  }
  // 2) متاجر بقايا التكرار — قبل مالكيها
  // B2 (Phase B): KYB صار Restrict على البائع — يُمحى قبل حذف المتجر
  const vendors = await setupDb.vendor.findMany({
    where: { name: { contains: "التكرار" } },
    select: { id: true },
  });
  for (const v of vendors) {
    await setupDb.kybVerification
      .deleteMany({ where: { vendorId: v.id } })
      .catch(() => {});
    await setupDb.vendor.delete({ where: { id: v.id } }).catch(() => {});
  }
  // 3) مستخدمو الاختبار (golden- للتأكيد وvendor- لبائعي البقايا)
  const users = await setupDb.user.findMany({
    where: {
      OR: [
        { email: { startsWith: "golden-" } },
        { email: { startsWith: "vendor-" } },
      ],
    },
    select: { id: true },
  });
  for (const u of users) {
    const bookings = await setupDb.booking.findMany({
      where: { userId: u.id },
      select: { id: true },
    });
    for (const b of bookings) {
      await setupDb.payoutRecord
        .deleteMany({ where: { bookingId: b.id } })
        .catch(() => {});
      await setupDb.platformRevenue
        .deleteMany({ where: { bookingId: b.id } })
        .catch(() => {});
      await setupDb.contract
        .deleteMany({ where: { bookingId: b.id } })
        .catch(() => {});
      await setupDb.payment
        .deleteMany({ where: { bookingId: b.id } })
        .catch(() => {});
      // H5 (Phase H): مطالبات التأمين Restrict على الحجز — تُمحى قبله
      await setupDb.insuranceClaim
        .deleteMany({ where: { bookingId: b.id } })
        .catch(() => {});
      await setupDb.booking.delete({ where: { id: b.id } }).catch(() => {});
    }
    await setupDb.transaction.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await setupDb.notification.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await setupDb.payment.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await setupDb.session.deleteMany({ where: { userId: u.id } }).catch(() => {});
    // B2 (Phase B): علاقات Restrict الجديدة (تدقيق/امتثال/مالي) — تُمحى
    // صراحةً قبل حذف المستخدم وإلا سُدّ الحذف على مستوى القاعدة:
    await setupDb.activityLog.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await setupDb.payoutRequest.deleteMany({ where: { userId: u.id } }).catch(() => {});
    await setupDb.identityVerification
      .deleteMany({ where: { userId: u.id } })
      .catch(() => {});
    await setupDb.kybVerification
      .deleteMany({ where: { userId: u.id } })
      .catch(() => {});
    // H5 (Phase H): مطالبات التأمين Restrict على المستخدم — تُمحى قبله
    await setupDb.insuranceClaim
      .deleteMany({ where: { userId: u.id } })
      .catch(() => {});
    await setupDb.user.delete({ where: { id: u.id } }).catch(() => {});
  }
}
