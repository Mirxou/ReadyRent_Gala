import { NextRequest, NextResponse } from "next/server";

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
 *     على ملاحقة التحويلات عبر fetch).
 * ملاحظة: redirect_uri يشير إلى /api/auth/google/callback — مسار ردّ
 * النداء غير موجود في المانح ولا هنا (خارج نطاق هذه المهمة)؛ إعداد
 * GOOGLE_CLIENT_ID يجب أن يسمح بهذا العنوان.
 */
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
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${origin}/api/auth/google/callback`,
      response_type: "code",
      scope: "openid email profile",
      access_type: "offline",
      prompt: "select_account",
    });
    const consentUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

    // عملاء fetch (JSON) يأخذون الرابط لفتحه من المتصفح مباشرة
    if ((req.headers.get("accept") ?? "").includes("application/json")) {
      return NextResponse.json({ authUrl: consentUrl });
    }

    // التنقل المباشر من المتصفح → تحويل إلى Google
    return NextResponse.redirect(consentUrl, 302);
  } catch (e) {
    console.error("auth/google GET error:", e);
    return NextResponse.json(
      { error: "حدث خطأ داخلي في الخادم" },
      { status: 500 }
    );
  }
}
