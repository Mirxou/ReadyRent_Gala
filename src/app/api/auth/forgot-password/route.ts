import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import {
  checkLoginRateLimit,
  checkForgotPasswordRateLimit,
  getClientIp,
} from "@/lib/rate-limiter";
import { queueEmail, renderResetPasswordEmail } from "@/lib/email-outbox";

/**
 * ═══════════════════════════════════════════════════════════════
 * STANDARD — Forgot Password API Route (مهمة 7-a)
 * POST /api/auth/forgot-password — طلب إعادة تعيين كلمة المرور (عام، بلا جلسة)
 * ═══════════════════════════════════════════════════════════════
 * منقول من _legacy_app/api/auth/forgot-password/route.ts مع التكييف:
 * - المغلف {success, data} ← JSON مجرّد وأخطاء عربية
 * - logger ← console.error
 * - checkSmsRateLimit (3/ساعة/IP) غير موجود في التطبيق النشط ←
 *   checkLoginRateLimit (5/15د/IP) — أقرب محدّد متاح في صرامة المانح
 * - بنية الرمز نفسها حرفياً (آلية ActivityLog):
 *   rawToken = crypto.randomBytes(32).toString("hex") عمره ساعة، ولا يُخزَّن
 *   الرمز نفسه أبداً — فقط هاش bcrypt له:
 *   action = "reset_token:<bcryptHash>:<expiresAtMs>" / target = "password_reset"
 *   (إصلاح P2-32 في المانح: صيغة ms رقمية لا ISO لتجنب علّة الانقسام على ':')
 * - مضاد للإحصاء: يُرجَع دائماً نجاح عام بذات الرسالة سواء وُجد البريد أم لا
 *
 * ── F2 (Phase F): تسليم البريد عبر الصندوق الصادر ──
 * انحراف «لا بنية بريد» السابق أُلغي — الصندوق الصادر (email-outbox)
 * موجود ويخدم مسارات مالية قائمة. الآن: عند وجود المستخدم يُولَّد الرمز
 * ويُصفَّر بريد PASSWORD_RESET عبر queueEmail (كتابة EmailLog قبل
 * التسليم — عطل Resend يُفشل التسليم لا دفتر التدقيق، ولا يُفشل الطلب).
 * رابط الإعادة يُبنى من NEXT_PUBLIC_APP_URL ثم NEXT_PUBLIC_BASE_URL ثم
 * origin الطلب — الوجهة /reset-password?token= (سطح الرابط الصفحي
 * يصل مع Phase G — مسارات URL). dev_token يبقى حصرياً لغير الإنتاج
 * كمرآة تطوير (نفس التعاقد مع auth-dialog) — في الإنتاج لا يُسرَّب أبداً.
 * ═══════════════════════════════════════════════════════════════
 */

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // ساعة واحدة
const GENERIC_SUCCESS_AR = "إذا كان البريد مسجلاً سيصلك رمز إعادة التعيين";

/** القاعدة العامة للروابط: NEXT_PUBLIC_APP_URL ← NEXT_PUBLIC_BASE_URL ← origin الطلب */
function resolveAppBaseUrl(req: NextRequest): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    new URL(req.url).origin
  ).replace(/\/+$/, "");
}

export async function POST(req: NextRequest) {
  try {
    // ── تحديد المعدل بالـ IP (المانح: 3/ساعة عبر checkSmsRateLimit) ──
    const ip = getClientIp(req);
    const ipRate = await checkLoginRateLimit(ip);
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: "محاولات كثيرة. حاول بعد قليل." },
        { status: 429 }
      );
    }

    // ── حدّ حجم الجسم 1024 بايت (readValidatedBody في المانح) ──
    const raw = await req.text().catch(() => "");
    if (raw.length > 1024) {
      return NextResponse.json(
        { error: "بيانات كبيرة جداً" },
        { status: 413 }
      );
    }
    const body: Record<string, unknown> = raw
      ? JSON.parse(raw) as Record<string, unknown>
      : {};

    const email = typeof body.email === "string" ? body.email : "";
    if (!email) {
      return NextResponse.json(
        { error: "البريد الإلكتروني مطلوب" },
        { status: 400 }
      );
    }
    const normalizedEmail = email.trim().toLowerCase();

    // ── تحديد المعدل لكل بريد: 3/ساعة (إصلاح P2-33 في المانح، حرفياً) ──
    // يُفحص قبل قاعدة البيانات؛ وإن لم يوجد البريد نُبقي النجاح العام
    // (مضاد الإحصاء) لكن العدّاد يسجّل الطلب فلا يمكن جسّ النهاية بلا حدود.
    const emailRate = await checkForgotPasswordRateLimit(normalizedEmail);
    if (!emailRate.allowed) {
      return NextResponse.json(
        { error: "محاولات كثيرة على هذا البريد. حاول بعد ساعة." },
        { status: 429 }
      );
    }

    // ── البحث عن المستخدم ──
    const user = await db.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, isActive: true },
    });

    // ── توليد الرمز وتخزين هاشه في ActivityLog (آلية المانح حرفياً) ──
    let devToken: string | null = null;
    if (user && user.isActive) {
      const rawToken = crypto.randomBytes(32).toString("hex");
      const expiresAt = Date.now() + RESET_TOKEN_TTL_MS;

      // هاش bcrypt (جولات 10) — الرمز الخام لا يُخزَّن أبداً
      const tokenHash = await bcrypt.hash(rawToken, 10);
      await db.activityLog.create({
        data: {
          userId: user.id,
          // الصيغة: reset_token:<bcryptHash>:<expiresAtMs>
          action: `reset_token:${tokenHash}:${expiresAt}`,
          target: "password_reset",
        },
      });
      devToken = rawToken;

      // ── F2: بريد حقيقي عبر الصندوق الصادر (لا يرمي أبداً — عطل
      // التسليم يُسجَّل في EmailLog ولا يُفشل الطلب) ──
      const resetUrl = `${resolveAppBaseUrl(req)}/reset-password?token=${rawToken}`;
      const { subject, html } = renderResetPasswordEmail({
        resetUrl,
        expiresInMinutes: RESET_TOKEN_TTL_MS / 60_000,
      });
      const emailResult = await queueEmail({
        to: normalizedEmail,
        subject,
        html,
        kind: "PASSWORD_RESET",
        userId: user.id,
      });
      if (!emailResult.ok) {
        logger.warn(
          "api/auth/forgot-password",
          "reset email delivery failed (logged in outbox)",
          { logId: emailResult.logId, error: emailResult.error }
        );
      }
    }

    // ── نجاح عام دائماً لمنع إحصاء البريد المسجل (كما في المانح) ──
    const payload: Record<string, string> = {
      message: GENERIC_SUCCESS_AR,
    };
    if (process.env.NODE_ENV !== "production" && devToken) {
      // مرآة التطوير فقط: الرمز يُعرض هنا بجانب البريد الحقيقي —
      // في الإنتاج يُحذف الحقلان ولا يُسرَّب الرمز أبداً.
      payload.dev_token = devToken;
      payload.dev_note_ar =
        "وضع التطوير: الرمز يُعرض هنا بدل البريد — في الإنتاج يُرسل بالبريد";
    }
    return NextResponse.json(payload);
  } catch (e) {
    logger.error("api/auth/forgot-password", "auth/forgot-password error:", { error: errorMessage(e) });
    // نُبقي النجاح العام لمنع تسريب أي معلومات (كما في المانح)
    return NextResponse.json({ message: GENERIC_SUCCESS_AR });
  }
}
