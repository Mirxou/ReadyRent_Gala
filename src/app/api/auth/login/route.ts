import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  hashSessionToken,
} from "@/lib/session";
import {
  isRateLimited,
  recordRateFailure,
  LOGIN_FAIL_KEY,
  LOGIN_FAIL_MAX,
  LOGIN_FAIL_WINDOW_MS,
  getClientIp,
} from "@/lib/rate-limiter";

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const SESSION_DAYS = 7;

export async function POST(req: NextRequest) {
  try {
    // SEC-VICTORY (H-3): حاجز الرشّ — عدّ الإخفاقات وحدها (نمط fail-only):
    // النجاح لا يستهلك حداً (تسامح CGNAT وبيئات الاختبار)، و20 إخفاقاً/
    // 15 دقيقة من IP واحد تحظره — يوقف رشّ كلمة واحدة عبر بريدات كثيرة
    // (قفل الحساب 5/حساب لا يوقف الرشّ لأنه محاولة واحدة لكل حساب).
    const ip = getClientIp(req);
    const failKey = LOGIN_FAIL_KEY(ip);
    if (await isRateLimited(failKey, LOGIN_FAIL_MAX, LOGIN_FAIL_WINDOW_MS)) {
      return NextResponse.json(
        { error: "محاولات دخول كثيرة — حاول بعد قليل" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const email =
      typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "البريد الإلكتروني وكلمة المرور مطلوبان" },
        { status: 400 }
      );
    }

    const user = await db.user.findUnique({ where: { email } });
    if (!user) {
      // SEC-VICTORY (H-3): dummy bcrypt قبل الرد — يوحّد توقيت الاستجابة
      // بين البريد المسجل وغير المسجل فلا يُقاس وجود الحساب بالزمن.
      await bcrypt.compare(password, "$2a$10$C6UzMDM.MtLKaxSuXN0KNO7I6iQ6lVJbDE0Z5e2b7e6f8g9h0i1j2");
      recordRateFailure(failKey, LOGIN_FAIL_WINDOW_MS);
      return NextResponse.json(
        { error: "بيانات الدخول غير صحيحة" },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        { error: "الحساب معطّل — تواصل مع الدعم" },
        { status: 403 }
      );
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return NextResponse.json(
        { error: "الحساب مُقفل مؤقتاً بسبب محاولات فاشلة متكررة" },
        { status: 423 }
      );
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      recordRateFailure(failKey, LOGIN_FAIL_WINDOW_MS);
      const attempts = user.failedLoginAttempts + 1;
      await db.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil:
            attempts >= MAX_ATTEMPTS
              ? new Date(Date.now() + LOCK_MINUTES * 60_000)
              : null,
        },
      });
      return NextResponse.json(
        { error: "بيانات الدخول غير صحيحة" },
        { status: 401 }
      );
    }

    // Success — create session
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    // SEC-DB-LEAK (P0-1): يُخزَّن SHA-256 للرمز — الكوكي يحمل الخام فقط
    await db.session.create({ data: { userId: user.id, token: hashSessionToken(token), expiresAt } });
    await db.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });

    const res = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        trustScore: user.trustScore,
        walletBalance: user.walletBalance,
        isVerified: user.isVerified,
      },
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(SESSION_DAYS * 24 * 60 * 60));
    return res;
  } catch (e) {
    console.error("login error:", e);
    return NextResponse.json(
      { error: "خطأ في الخادم — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
