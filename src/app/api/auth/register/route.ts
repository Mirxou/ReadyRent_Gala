import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { normalizeDzPhone } from "@/lib/phone";
import crypto from "crypto";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  hashSessionToken,
} from "@/lib/session";
import { checkRegisterRateLimit, getClientIp } from "@/lib/rate-limiter";

/**
 * POST /api/auth/register — إنشاء حساب سيادي ذاتي (منقول من النسخة القديمة).
 * إنشاء مستخدم بدور customer ثم فتح جلسة وضبط كوكي sr_session تماماً كما في
 * مسار الدخول (نفس الحمولة والآلية — انظر src/app/api/auth/login/route.ts).
 * قواعد التحقق من مانح التبرع (مضمّنة في هذا الملف — مرجع القديم فقط):
 *   - البريد بصيغة صحيحة (يُطبَّق توحييد الحالة — القواميس تُخزَّن صغيرة)
 *   - كلمة المرور ≥ 8 أحرف + تطابق التأكيد
 *   - اسم المستخدم اختياري (3–30) — يُشتق من البريد إن غاب ويجب أن يكون فريداً
 *   - الهاتف اختياري (≤ 20) — المانح لا يتحقق صيغة جزائرية هنا
 */

const SESSION_DAYS = 7;

export async function POST(req: NextRequest) {
  try {
    // ── Rate limiting: 3 محاولات / ساعة / IP ──
    const ip = getClientIp(req);
    const rateCheck = await checkRegisterRateLimit(ip);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "محاولات تسجيل كثيرة — حاول بعد ساعة" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const b = body as Record<string, unknown>;
    if (JSON.stringify(b).length > 1024) {
      return NextResponse.json({ error: "بيانات كبيرة جداً" }, { status: 413 });
    }

    // ── استخراج الحقول (يقبل camelCase و snake_case كما في المانح) ──
    const emailRaw =
      typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    const password = typeof b.password === "string" ? b.password : "";
    const confirmPasswordRaw =
      typeof b.confirmPassword === "string"
        ? b.confirmPassword
        : typeof b.password_confirm === "string"
          ? b.password_confirm
          : undefined;
    const firstName =
      (typeof b.firstName === "string" ? b.firstName.trim() : undefined) ??
      (typeof b.first_name === "string" ? b.first_name.trim() : undefined);
    const lastName =
      (typeof b.lastName === "string" ? b.lastName.trim() : undefined) ??
      (typeof b.last_name === "string" ? b.last_name.trim() : undefined);
    const username =
      typeof b.username === "string" && b.username.trim()
        ? b.username.trim()
        : undefined;
    const phone =
      (typeof b.phone === "string" ? b.phone.trim() : undefined) || undefined;

    // ── التحقق (قواعد المانح) ──
    if (!emailRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      return NextResponse.json(
        { error: "صيغة البريد الإلكتروني غير صحيحة" },
        { status: 400 }
      );
    }
    if (password.length < 8) {
      return NextResponse.json(
        { error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل" },
        { status: 400 }
      );
    }
    if (confirmPasswordRaw !== undefined && confirmPasswordRaw !== password) {
      return NextResponse.json(
        { error: "كلمة المرور وتأكيدها غير متطابقتين" },
        { status: 400 }
      );
    }
    if (username && (username.length < 3 || username.length > 30)) {
      return NextResponse.json(
        { error: "اسم المستخدم يجب أن يكون بين 3 و 30 حرفاً" },
        { status: 400 }
      );
    }
    if (firstName && firstName.length > 100) {
      return NextResponse.json(
        { error: "الاسم الأول طويل جداً" },
        { status: 400 }
      );
    }
    if (lastName && lastName.length > 100) {
      return NextResponse.json(
        { error: "الاسم الأخير طويل جداً" },
        { status: 400 }
      );
    }
    if (phone && phone.length > 20) {
      return NextResponse.json({ error: "رقم الهاتف غير صالح" }, { status: 400 });
    }
    // PHONE-UNIQUE (v): الهاتف صار معرّف دخول (OTP) — إن قُدّم فيجب أن
    // يكون رقماً جزائرياً صالحاً، ويُخزَّن مُطبَّعاً (0XXXXXXXXX) كي
    // يطابق مؤشر الفرادة ومسار الدخول بالهاتف. (سابقاً: أي نص ≤ 20 حرفاً)

    // ── فرادة البريد (غير حساسة للحالة — التخزين موحّد بأحرف صغيرة) ──
    const existingUser = await db.user.findUnique({
      where: { email: emailRaw },
    });
    if (existingUser) {
      return NextResponse.json(
        { error: "هذا البريد الإلكتروني مسجل مسبقاً" },
        { status: 409 }
      );
    }

    // ── فرادة الهاتف (مثل البريد) قبل الإنشاء ──
    const normalizedPhone = phone ? normalizeDzPhone(phone) : undefined;
    if (phone && !normalizedPhone) {
      return NextResponse.json(
        {
          error:
            "صيغة رقم الهاتف غير صحيحة — أدخل رقماً جزائرياً مثل 0555123456",
        },
        { status: 400 }
      );
    }
    if (normalizedPhone) {
      const existingPhone = await db.user.findUnique({
        where: { phone: normalizedPhone },
      });
      if (existingPhone) {
        return NextResponse.json(
          { error: "رقم الهاتف مرتبط بحساب آخر" },
          { status: 409 }
        );
      }
    }

    // ── اسم المستخدم: اختياري، يُشتق من البريد إن غاب، ويجب أن يكون فريداً ──
    let finalUsername: string | null = null;
    if (username) {
      finalUsername = username;
    } else {
      const derived = emailRaw.split("@")[0].replace(/[^a-zA-Z0-9._-]/g, "");
      finalUsername = derived.length >= 3 && derived.length <= 30 ? derived : null;
    }
    if (finalUsername) {
      const existingUsername = await db.user.findFirst({
        where: { username: finalUsername },
      });
      if (existingUsername) {
        return NextResponse.json(
          { error: "اسم المستخدم مستخدم مسبقاً" },
          { status: 409 }
        );
      }
    }

    // ── إنشاء المستخدم (دور customer — hash bcrypt بجولات المانح 12) ──
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await db.user.create({
      data: {
        email: emailRaw,
        passwordHash,
        username: finalUsername,
        firstName: firstName || null,
        lastName: lastName || null,
        phone: normalizedPhone ?? null,
        role: "customer",
        // trustScore/walletBalance تُترك لقيم المخطط الافتراضية كما يفعل المانح
      },
    });

    // ── فتح الجلسة وضبط الكوكي — نفس آلية مسار الدخول حرفياً ──
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(
      Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
    );
    await db.session.create({
      data: { userId: user.id, token: hashSessionToken(token), expiresAt },
    });

    const res = NextResponse.json(
      {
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
      },
      { status: 201 }
    );
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(SESSION_DAYS * 24 * 60 * 60));
    return res;
  } catch (e) {
    console.error("register error:", e);
    return NextResponse.json(
      { error: "خطأ في الخادم — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
