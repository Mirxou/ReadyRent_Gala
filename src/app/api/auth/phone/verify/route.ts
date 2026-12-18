import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  hashSessionToken,
} from "@/lib/session";
import { checkLoginRateLimit, getClientIp } from "@/lib/rate-limiter";
import { normalizeDzPhone, verifyOtp } from "../_otp-store";

/**
 * POST /api/auth/phone/verify — تحقق رمز OTP ثم فتح جلسة.
 * منقول من _legacy_app/api/auth/phone/verify: المانح اكتفى بالتحقق من
 * الرمز (verifyPhoneCode) وأعاد { success } دون إنشاء مستخدم/جلسة — ذلك
 * كان يتم في طبقة أخرى غير موجودة في المتبرع. هنا نُكمل الدورة كما في
 * مسارات التطبيق الجديد (login/register):
 *   - حدود الدخول: checkLoginRateLimit (5/15 دقيقة/IP — نفس المانح).
 *   - find-or-create مستخدم برقم الهاتف (User.phone موجود في المخطط):
 *     بريد مُصنَّع فريد {digits}@phone.standard.dz، اسم مستخدم مشتق من
 *     الأرقام بقواعد register (3–30 حرفاً وفرادة)، role=customer،
 *     passwordHash = bcrypt لسرّ عشوائي (حساب بلا كلمة مرور قابلة للتخمين).
 *   - الجلسة وكوكي sr_session حرفياً كما في src/app/api/auth/login/route.ts.
 *   - الاستجابة { user } بنفس حقول الدخول حرفياً لتطابق SessionUser.
 */

const SESSION_DAYS = 7;

export async function POST(req: NextRequest) {
  try {
    // ── حدود الدخول (نفس المانح) ──
    const ip = getClientIp(req);
    const rateCheck = await checkLoginRateLimit(ip);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: "محاولات كثيرة جداً. حاول بعد قليل.",
          retry_after_ms: rateCheck.retryAfterMs,
        },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const rawPhone = typeof body?.phone === "string" ? body.phone : "";
    const code = typeof body?.code === "string" ? body.code.trim() : "";

    if (!rawPhone.trim()) {
      return NextResponse.json(
        { error: "رقم الهاتف مطلوب" },
        { status: 400 }
      );
    }
    if (!code || !/^\d{6}$/.test(code)) {
      return NextResponse.json(
        { error: "رمز التحقق مطلوب — 6 أرقام" },
        { status: 400 }
      );
    }

    const phone = normalizeDzPhone(rawPhone);
    if (!phone) {
      return NextResponse.json(
        { error: "صيغة رقم الهاتف غير صحيحة" },
        { status: 400 }
      );
    }

    // ── التحقق من الرمز (رسالة المانح الموحدة) ──
    if (!verifyOtp(phone, code)) {
      return NextResponse.json(
        { error: "رمز التحقق غير صحيح أو منتهي الصلاحية" },
        { status: 401 }
      );
    }

    // ── find-or-create مستخدم برقم الهاتف ──
    // PHONE-UNIQUE (v): phone @unique الآن — findUnique حتمي ومفهرس O(1)
    // بدل findFirst الذي كان يُعيد صفاً عشوائياً لو تكرر الرقم تاريخياً.
    let user = await db.user.findUnique({ where: { phone } });

    // نفس حراس مسار الدخول: معطّل → 403، مُقفل → 423
    if (user && !user.isActive) {
      return NextResponse.json(
        { error: "الحساب معطّل — تواصل مع الدعم" },
        { status: 403 }
      );
    }
    if (user && user.lockedUntil && user.lockedUntil > new Date()) {
      return NextResponse.json(
        { error: "الحساب مُقفل مؤقتاً بسبب محاولات فاشلة متكررة" },
        { status: 423 }
      );
    }

    if (!user) {
      const digits = phone.replace(/\D/g, "");
      let email = `${digits}@phone.standard.dz`;
      if (await db.user.findUnique({ where: { email } })) {
        // تصادم نادر (بريد قائم لنفس الأرقام) → لاحقة عشوائية قصيرة
        email = `${digits}-${crypto.randomBytes(2).toString("hex")}@phone.standard.dz`;
      }

      // اسم المستخدم: اشتقاق register من البريد (الأرقام قيد 3–30)
      let username: string | null = null;
      if (
        digits.length >= 3 &&
        digits.length <= 30 &&
        !(await db.user.findFirst({ where: { username: digits } }))
      ) {
        username = digits;
      } else {
        const alt = `dz${digits.slice(-7)}`;
        if (!(await db.user.findFirst({ where: { username: alt } }))) {
          username = alt;
        }
      }

      // كلمة مرور غير قابلة للاستخدام — الدخول فقط عبر رمز الهاتف
      const passwordHash = await bcrypt.hash(
        crypto.randomBytes(32).toString("hex"),
        12
      );

      user = await db.user.create({
        data: {
          email,
          passwordHash,
          username,
          phone,
          role: "customer",
          // trustScore/walletBalance/isVerified → قيم المخطط الافتراضية
        },
      });
    }

    // ── فتح الجلسة وضبط الكوكي — نفس آلية مسار الدخول حرفياً ──
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(
      Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
    );
    await db.session.create({
      data: { userId: user.id, token: hashSessionToken(token), expiresAt },
    });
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
    console.error("auth/phone/verify error:", e);
    return NextResponse.json(
      { error: "حدث خطأ داخلي في الخادم" },
      { status: 500 }
    );
  }
}
