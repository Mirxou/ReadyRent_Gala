import { NextRequest, NextResponse } from "next/server";

// ═══════════════════════════════════════════════════════════════
// STANDARD — حارس CSRF المركزي + معرف الارتباط x-request-id (PHASE-D1)
// ═══════════════════════════════════════════════════════════════
// المعمارية السيادية للدفاع: ثلاث طبقات مستقلة تعمل معاً:
//   1. SameSite=Lax على كوكي sr_session (session.ts) — المتصفحات
//      الحديثة لا ترسل الكوكي عبر طلبات POST عبر النطاقات.
//   2. هذا الوسيط — تحقق مركزي من المنشأ (Origin/Referer/
//      Sec-Fetch-Site) على كل الطرقات المتغيّرة (POST/PUT/PATCH/
//      DELETE) وفق توصية OWASP Cross-Site Request Forgery
//      Prevention Cheat Sheet عند غياب التوكن.
//   3. توقيع HMAC على webhook Chargily ( Chargily SDK ) — مستقل
//      كلياً عن الكوكيز.
//
// قواعد الحارس (حذر بلا كسر):
//   • طلب بلا كوكي جلسة → يمرّ (لا شيء يُزوَّر؛ المسارات تحمي نفسها بـ 401).
//   • Origin موجود ومغاير للمضيف → 403 (المتصفحات ترسل Origin دائماً
//     على POST العابر للنطاقات).
//   • Origin غائب → نفحص Referer إن وُجد؛ مغاير → 403.
//   • Sec-Fetch-Site موجود وقيمته cross-site → 403 (إشارة المتصفح
//     الحديث الصريحة).
//   • غياب المؤشرات الثلاثة → يمرّ (عميل غير متصفح: الاختبارات،
//     خوادم Chargily، الرقابة الصحيّة — CSRF هجوم متصفح أصلاً).
//
// المعفاون (عميل خادم-إلى-خادم موقّع):
//   • /api/payments/webhook — توقيع HMAC خاص؛ لا كوكي ولا متصفح.
// ═══════════════════════════════════════════════════════════════

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// ─── D1: معرف الارتباط (Correlation ID) ───
// كل استجابة API تحمل x-request-id: تُعاد من الرأس الوارد إن كان
// صالحاً (ربط تتبع موزع من موازن حمل أمامي) وإلا يُولَّد UUID —
// بحيث يُقرن سطر السجل الواحد بطلب واحد عبر كل الطبقات.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function resolveRequestId(req: NextRequest): string {
  const incoming = req.headers.get("x-request-id");
  if (incoming && REQUEST_ID_PATTERN.test(incoming)) return incoming;
  return crypto.randomUUID();
}

function withRequestId(res: NextResponse, requestId: string): NextResponse {
  res.headers.set("x-request-id", requestId);
  return res;
}

/** مسارات خادم-إلى-خادم بلا كوكي جلسة — محمية بتوقيعها الخاص. */
const CSRF_EXEMPT_PATHS = new Set(["/api/payments/webhook"]);

/** قيم Sec-Fetch-Site الموثوقة (same-site يشمل منفذاً مختلفاً على ذات الموقع). */
const TRUSTED_FETCH_SITES = new Set(["same-origin", "same-site", "none"]);

function deny(requestId: string): NextResponse {
  return withRequestId(
    NextResponse.json(
      { error: "طلب عبر نطاق آخر مرفوض — تحقق أمني CSRF", code: "CSRF_BLOCKED" },
      { status: 403 }
    ),
    requestId
  );
}

/** مقارنة منشأ URI بمضيف الطلب الحالي (أي فشل تحليل = غير موثوق). */
function originMatchesHost(originUrl: string, host: string): boolean {
  try {
    return new URL(originUrl).host === host;
  } catch {
    return false;
  }
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const requestId = resolveRequestId(req);

  if (!UNSAFE_METHODS.has(req.method) || CSRF_EXEMPT_PATHS.has(pathname)) {
    return withRequestId(NextResponse.next(), requestId);
  }

  // لا كوكي جلسة → لا شيء قابل للتزوير: المسارات تحمي نفسها.
  if (!req.cookies.get("sr_session")?.value) {
    return withRequestId(NextResponse.next(), requestId);
  }

  const host = req.headers.get("host") ?? req.nextUrl.host;

  // 1) Origin — الإشارة الأساسية (تُرسل إلزامياً على الطفرات العابرة للنطاقات)
  const origin = req.headers.get("origin");
  if (origin) {
    if (!originMatchesHost(origin, host)) return deny(requestId);
    return withRequestId(NextResponse.next(), requestId); // origin موثوق: لا حاجة لفحص أدنى قوة
  }

  // 2) Referer — الاحتياط القديم (المتصفحات التي لا ترسل Origin)
  const referer = req.headers.get("referer");
  if (referer) {
    if (!originMatchesHost(referer, host)) return deny(requestId);
    return withRequestId(NextResponse.next(), requestId);
  }

  // 3) Sec-Fetch-Site — إشارة المتصفح الحديث الصريحة
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && !TRUSTED_FETCH_SITES.has(fetchSite)) {
    return deny(requestId);
  }

  // غياب المؤشرات الثلاثة مع كوكي صالح: عميل غير متصفح يحمل الكوكي
  // مبرمجياً (اختباراتنا/تكاملنا) — ثقة مؤقتة موثقة؛ التزوير عبر كوكي
  // مسروق خارج نطاق CSRF أصلاً (يتطلب جلسة أمنية مستقلة).
  return withRequestId(NextResponse.next(), requestId);
}

export const config = {
  matcher: ["/api/:path*"],
};
