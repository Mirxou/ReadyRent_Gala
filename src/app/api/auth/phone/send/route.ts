import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import crypto from "crypto";
import { rateLimit, getClientIp } from "@/lib/rate-limiter";
import { normalizeDzPhone } from "@/lib/phone";
import { issueOtp, OTP_TTL_MS } from "../_otp-store";

/**
 * POST /api/auth/phone/send — إرسال رمز تحقق إلى هاتف جزائري.
 * منقول من _legacy_app/api/auth/phone/send: المانح استدعى sendPhoneVerification
 * (lib/social-auth — Twilio) بتحقق صيغة الرقم وحدود إرسال SMS + غلاف
 * success/message_ar. طبقة الرسائل غير موجودة هنا، لذا:
 *   - التحقق من الصيغة: 0[5-7] + 8 أرقام (أو +213/00213) — نفس القواعد.
 *   - الرمز: 6 أرقام عبر crypto.randomInt يُخزَّن في _otp-store (10 دقائق).
 *   - حدود الإرسال: منفذ rateLimit العام (نفس مكتبة المانح في التطبيق الجديد).
 *   - وضع التطوير: لا شبكة SMS في هذا الصندوق، فالرمز يعاد في dev_code
 *     ليعمل الدخول بالهاتف من طرف إلى طرف (dev_note_ar تشرح ذلك).
 * أخطاء العميل بالعربية بصيغة { error } كما في مسارات الدخول الجديدة،
 * مع retry_after_ms عند 429 كما في المانح.
 */

/** إرسال SMS: 5 / 15 دقيقة / IP (معادل checkSmsRateLimit في المانح) */
const SMS_IP_MAX = 5;
const SMS_IP_WINDOW_MS = 15 * 60 * 1000;
/** و3 أرقام / 10 دقائق / رقم — يمنع قصف رقم واحد بنافذة صلاحية الرمز */
const SMS_PHONE_MAX = 3;

export async function POST(req: NextRequest) {
  try {
    // ── حدود الإرسال (IP ثم الرقم) ──
    const ip = getClientIp(req);
    const ipCheck = await rateLimit(`sms:${ip}`, SMS_IP_MAX, SMS_IP_WINDOW_MS);
    if (!ipCheck.allowed) {
      return NextResponse.json(
        {
          error: "محاولات كثيرة جداً. حاول بعد قليل.",
          retry_after_ms: ipCheck.retryAfterMs,
        },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const rawPhone = typeof body?.phone === "string" ? body.phone : "";

    if (!rawPhone.trim()) {
      return NextResponse.json(
        { error: "رقم الهاتف مطلوب" },
        { status: 400 }
      );
    }

    const phone = normalizeDzPhone(rawPhone);
    if (!phone) {
      return NextResponse.json(
        { error: "صيغة رقم الهاتف غير صحيحة — أدخل رقماً جزائرياً مثل 0555123456" },
        { status: 400 }
      );
    }

    const phoneCheck = await rateLimit(
      `sms-phone:${phone}`,
      SMS_PHONE_MAX,
      OTP_TTL_MS
    );
    if (!phoneCheck.allowed) {
      return NextResponse.json(
        {
          error: "طلبت رموزاً كثيرة لهذا الرقم — حاول بعد قليل",
          retry_after_ms: phoneCheck.retryAfterMs,
        },
        { status: 429 }
      );
    }

    // ── توليد رمز 6 أرقام وإصداره ──
    const code = crypto.randomInt(100000, 1000000).toString();
    issueOtp(phone, code);

    // SEC-VICTORY (C-1): الرمز يعاد في الاستجابة حصراً خارج الإنتاج —
    // في الإنتاج يجب ألا يغادر الرمز الخادم إطلاقاً (سيُسلَّم لمزوّد SMS عند
    // توصيله). هذه بوابة بيئة مثبتة كنمط البوابات الأخرى (topup/confirm,
    // forgot-password) — إغلاق ثغرة استيلاء على أي حساب مربوط بهاتف.
    const isProduction = process.env.NODE_ENV === "production";

    return NextResponse.json({
      ok: true,
      expires_in_ms: OTP_TTL_MS,
      ...(isProduction
        ? {}
        : {
            // وضع التطوير: لا مزوّد SMS في هذا الصندوق — الرمز يعاد مباشرة
            dev_code: code,
            dev_note_ar: "وضع التطوير — الرمز معاد هنا بدل إرسال SMS",
          }),
    });
  } catch (e) {
    logger.error("api/api/auth/phone/send", "auth/phone/send error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ داخلي في الخادم" },
      { status: 500 }
    );
  }
}
