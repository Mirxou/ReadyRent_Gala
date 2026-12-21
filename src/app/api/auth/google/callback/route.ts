import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  hashSessionToken,
} from "@/lib/session";
import { SESSION_DAYS } from "@/lib/session";

/**
 * GET /api/auth/google/callback — ردّ نداء Google OAuth 2.0 (M-9).
 * الزر موجود منذ البداية لكن هذا المسار لم يكن موجوداً — النقر كان
 * ينتهي بـ 404 على accounts.google.com → موقعنا. الآن الدورة كاملة:
 *   1. تحقق state ضد كوكي google_oauth_state (منع CSRF على OAuth)
 *   2. تبديل code ↔ access_token عند https://oauth2.googleapis.com/token
 *      (يتطلب GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET)
 *   3. جلب الهوية من userinfo endpoint (openid connect)
 *   4. upsert المستخدم بالبريد (حساب جديد = role customer، بلا كلمة
 *      مرور قابلة للاستخدام — hash عشوائي فيمنع الدخول بكلمة مرور)
 *   5. فتح جلسة sr_session بنفس آلية login (بصمة SHA-256)
 *   6. تحويل إلى /panel مع تمرير خطأ عبر ?auth_error عند الفشل
 */
export async function GET(req: NextRequest) {
  const origin = new URL(req.url).origin;
  const fail = (code: string) =>
    NextResponse.redirect(`${origin}/panel?auth_error=${code}`, 302);

  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return fail("google_not_configured");
    }

    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const stateCookie = req.cookies.get("google_oauth_state")?.value;

    if (!code) return fail("google_no_code");
    if (!state || !stateCookie || state !== stateCookie) {
      return fail("google_state_mismatch");
    }

    // تبديل الرمز — قياسي OAuth 2.0 authorization code flow
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: `${origin}/api/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) {
      // لا نسجّل متن الاستجابة — قد يتضمن access_token في بعض أنماط الفشل.
      logger.error(
        "api/auth/google/callback",
        "google token exchange failed with status: " + tokenRes.status
      );
      return fail("google_token_failed");
    }
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const accessToken = tokenJson.access_token;
    if (!accessToken) return fail("google_token_missing");

    // هوية المستخدم — userinfo endpoint (openid)
    const profileRes = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!profileRes.ok) return fail("google_profile_failed");
    const profile = (await profileRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    const email = profile.email?.trim().toLowerCase();
    if (!email) return fail("google_no_email");

    const user = await db.user.upsert({
      where: { email },
      update: {}, // حساب موجود — نفس الدخول العادي، لا تغيير للدور
      create: {
        email,
        username: profile.name ?? email.split("@")[0],
        // hash عشوائي لا يطابق أي كلمة مرور حقيقية — الحساب يدخل
        // عبر Google فقط (password compare سيفشل دائماً)
        passwordHash: randomBytes(32).toString("hex"),
        firstName: profile.name ?? null,
        isVerified: profile.email_verified ?? false,
        role: "customer",
      },
    });
    if (!user.isActive) return fail("account_disabled");

    // جلسة — نفس آلية login (رمز خام بالكوكي، بصمة SHA-256 بالقاعدة)
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await db.session.create({
      data: { userId: user.id, token: hashSessionToken(token), expiresAt },
    });

    const res = NextResponse.redirect(`${origin}/panel`, 302);
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(SESSION_DAYS * 24 * 60 * 60));
    // استهلاك state — لا إعادة استخدام (تخفيف replay)
    res.cookies.set("google_oauth_state", "", { path: "/", maxAge: 0 });
    return res;
  } catch (e) {
    logger.error("api/api/auth/google/callback", "auth/google/callback error:", { error: e instanceof Error ? e.message : String(e) });
    return fail("google_unexpected");
  }
}
