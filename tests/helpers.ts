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
