import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { randomBytes } from "crypto";

/**
 * GET /api/auth/google — بدء الدخول عبر Google OAuth 2.0.
 * المانح (_legacy_app/api/auth/google) كان POST يستقبل { code } جاهزاً
 * ويبادله عبر lib/social-auth.googleAuth — بلا مسار callback وبلا بناء
 * لرابط الموافقة في المتبرع (بُني في طبقة غير موجودة لدينا).
 * هنا ننفّذ البداية الصحيحة: GET يوجّه المتصفح إلى صفحة موافقة Google.
 *   - بلا GOOGLE_CLIENT_ID → 503 { error } بالعربية (كما كان المانح
 *     يعيد 503 "Google login is not available at this time" عندما تفشل
 *     مكتبته غير المُعدّة).
 *   - مُعدّ → رابط موافقة Google القياسي (client_id + redirect_uri +
 *     response_type=code + scope openid/email/profile) بتحويل 302.
 *   - طلبات fetch (Accept: application/json) تأخذ { authUrl } بدلاً من
 *     التحويل — يتبعها المتصفح بـ window.location (تجنّب حاجز CORS
 *     على ملاقة التحويلات عبر fetch).
 * M-9 (مراجعة الإنتاج): callback لم يكن موجوداً — الزر كان ينتهي بـ 404.
 * الآن: state عشوائي يُخزَّن بكوكي httpOnly (google_oauth_state) ويُدسَ
 * في رابط الموافقة؛ callback يتحقق منه ضد CSRF قبل تبديل الرمز.
 */
const stateCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: 600, // 10 دقائق — عمر دورة الموافقة
  secure: process.env.NODE_ENV === "production",
};

export async function GET(req: NextRequest) {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return NextResponse.json(
        {
          error:
            "تسجيل الدخول عبر Google غير متاح حالياً — لم يتم إعداد مفتاح GOOGLE_CLIENT_ID على الخادم",
        },
        { status: 503 }
      );
    }

    const origin = new URL(req.url).origin;
    const state = randomBytes(24).toString("hex");

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${origin}/api/auth/google/callback`,
      response_type: "code",
      scope: "openid email profile",
      state,
      access_type: "offline",
      prompt: "select_account",
    });
    const consentUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

    if ((req.headers.get("accept") ?? "").includes("application/json")) {
      const res = NextResponse.json({ authUrl: consentUrl });
      res.cookies.set("google_oauth_state", state, stateCookieOptions);
      return res;
    }

    // التنقل المباشر من المتصفح → تحويل إلى Google (مع state)
    const res = NextResponse.redirect(consentUrl, 302);
    res.cookies.set("google_oauth_state", state, stateCookieOptions);
    return res;
  } catch (e) {
    logger.error("api/api/auth/google", "auth/google GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ داخلي في الخادم" },
      { status: 500 }
    );
  }
}
