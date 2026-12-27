// ═══════════════════════════════════════════════════════════════
// STANDARD — Email Outbox (GRAFT: كراء بلا همّ P2)
// Fuses two worlds: the durable EmailLog audit trail (ours) with
// the Resend provider already wired in lib/email.ts (theirs).
//
// Contract: queueEmail() persists BEFORE delivering. A Resend outage
// degrades delivery, never the audit trail. outbox-tab / admin can
// replay or inspect any message later.
// ═══════════════════════════════════════════════════════════════

import { db } from "@/lib/db";
import { sendEmail } from "./email";
import { logger, bestEffort } from "@/lib/logger";
import { escapeHtml } from "./escape-html";

export type EmailKind =
  | 'PAYMENT_RECEIPT'
  | 'MERCHANT_ORDER_ALERT'
  | 'LATE_WARNING'
  | 'ESCROW_RELEASED'
  | 'REVIEW_INVITE'
  // ──── GRAFT PHASE 3: payout loop ────
  | 'PAYOUT_REQUESTED'
  | 'PAYOUT_APPROVED'
  | 'PAYOUT_PAID'
  | 'PAYOUT_REJECTED'
  // ──── F2 (Phase F): استرداد كلمة المرور ────
  | 'PASSWORD_RESET';

export interface QueueEmailInput {
  to: string;
  subject: string;
  html: string;
  kind: EmailKind;
  bookingId?: string | null;
  userId?: string | null;
}

/**
 * نتيجة الصرّف — اتحاد ok حسباصطلاح AGENTS.md AGENTS.md (نفس القلبية مع
 * EmailSendResult في lib/email): الفرع الناجح يحمل رقم الصف،
 * والفاشل يحمل الخطأ و logId فارغاً إن فشلت الكتابة نفسها.
 */
export type QueueEmailResult =
  | { ok: true; logId: string }
  | { ok: false; logId: string | null; error: string };

/**
 * Persist an email to the outbox, then attempt delivery via Resend.
 * Never throws — a notification failure must not fail the business
 * transaction that triggered it (payment, release, overdue sweep).
 */
export async function queueEmail(input: QueueEmailInput): Promise<QueueEmailResult> {
  let logId: string;
  try {
    const log = await db.emailLog.create({
      data: {
        to: input.to,
        subject: input.subject,
        kind: input.kind,
        bookingId: input.bookingId ?? null,
        userId: input.userId ?? null,
        status: 'queued',
      },
    });
    logId = log.id;
  } catch (err) {
    // وعد «لا يرمي» يشمل أيضاً فشل الكتابة في دفتر الصادر نفسه —
    // المتصل (مسار مالي/مسح خلفي) لا يجب أن يُفشل بسبب البريد.
    const error = err instanceof Error ? err.message : String(err);
    logger.error('email-outbox', 'emailLog.create failed:', { error });
    return { ok: false, logId: null, error };
  }

  try {
    const result = await sendEmail({
      to: input.to,
      subject: input.subject,
      html: input.html,
    });

    if (result.ok) {
      await db.emailLog.update({ where: { id: logId }, data: { status: 'sent' } });
      return { ok: true, logId };
    }

    const error =
      result.reason === 'not_configured'
        ? 'provider not configured (RESEND_API_KEY missing)'
        : (result.error ?? 'provider returned ok=false');
    await db.emailLog.update({ where: { id: logId }, data: { status: 'failed', error } });
    return { ok: false, logId, error };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await db.emailLog.update({ where: { id: logId }, data: { status: 'failed', error } }).catch(bestEffort("email-outbox", "emailLog failed-status update failed"));
    return { ok: false, logId, error };
  }
}

/** Simple HTML wrapper — Arabic-first, RTL, consistent with the platform voice.
 *  F2 (Phase F): العنوان (title) نص ديناميكي عند الاستدعاء — يُهرَّب هنا
 *  في المصدر الوحيد بدل الثقة بالمتصلين (حقن HTML المخزَّن مغلَق بالحجر الأول).
 *  bodyHtml يبقى HTML مقصوداً — القيم الديناميكية داخله تُهرَّب عند الاستدعاء بـ escapeHtml. */
export function renderEmailHtml(title: string, bodyHtml: string): string {
  const safeTitle = escapeHtml(title);
  return `
  <div dir="rtl" style="font-family:'Cairo',Tahoma,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;">
    <h2 style="color:#111827;margin:0 0 12px;">${safeTitle}</h2>
    <div style="color:#374151;font-size:14px;line-height:1.8;">${bodyHtml}</div>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;" />
    <p style="color:#9ca3af;font-size:12px;margin:0;">STANDARD — كراء بلا همّ · هذا بريد آلي من منصة الثقة</p>
  </div>`;
}

// ═══════════════════════════════════════════════════════════════
// F2 (Phase F) — قالب بريد رمز إعادة تعيين كلمة المرور
// دالة خالصة قابلة للاختبار بلا DB ولا شبكة: كل القيم الديناميكية
// (الرابط، الصلاحية، اسم المستخدم) تُهرَّب بـ escapeHtml قبل الدسّ.
// ═══════════════════════════════════════════════════════════════

export interface ResetPasswordEmailInput {
  resetUrl: string;
  /** مدة صلاحية الرمز بالدقائق — يُعرض في البريد ليُطلب الفعل في الوقت */
  expiresInMinutes: number;
}

export function renderResetPasswordEmail(input: ResetPasswordEmailInput): {
  subject: string;
  html: string;
} {
  const safeUrl = escapeHtml(input.resetUrl);
  const subject = "إعادة تعيين كلمة المرور — STANDARD";
  const html = renderEmailHtml(
    "طلب إعادة تعيين كلمة المرور",
    `<p>توصلنا بطلب إعادة تعيين كلمة المرور لحسابك في STANDARD.</p>
     <p>اضغط على الرابط أدناه لتعيين كلمة مرور جديدة (الرابط صالح لمدة <strong>${escapeHtml(String(input.expiresInMinutes))} دقيقة</strong>):</p>
     <p style="text-align:center;margin:24px 0;">
       <a href="${safeUrl}" style="display:inline-block;background:#111827;color:#ffffff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:bold;">إعادة تعيين كلمة المرور</a>
     </p>
     <p>إن لم يكن هذا الرابط قابلاً للنقر، انسخه والصقه في شريط العنوان:</p>
     <p style="word-break:break-all;color:#6b7280;font-size:12px;">${safeUrl}</p>
     <p style="color:#9ca3af;font-size:12px;">إن لم تطلب إعادة التعيين، تجاهل هذه الرسالة — كلمة مرورك الحالية تبقى كما هي ولا تُشارك الرمز مع أي شخص.</p>`
  );
  return { subject, html };
}
