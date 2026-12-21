// ═══════════════════════════════════════════════════════════════
// STANDARD — Email Service (Resend)
// Gracefully handles missing RESEND_API_KEY — logs warning instead of crashing
// ═══════════════════════════════════════════════════════════════

import { Resend } from "resend";
import { logger } from "@/lib/logger";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

if (!resend) {
  logger.warn('email', 'RESEND_API_KEY not set — emails will be logged but not sent.');
}

export async function sendEmail({
  to,
  subject,
  html,
  from,
}: {
  to: string;
  subject: string;
  html: string;
  from?: string;
}): Promise<EmailSendResult> {
  if (!resend) {
    logger.warn('email', `RESEND_API_KEY not set — email not sent: ${subject} → ${to}`);
    return { ok: false, reason: 'not_configured' };
  }

  try {
    const { data, error } = await resend.emails.send({
      from: from || 'STANDARD <noreply@standardrent.dz>',
      to,
      subject,
      html,
    });

    if (error) throw error;

    logger.info('email', `sent: ${subject} → ${to} | ID: ${data?.id ?? ''}`);
    return { ok: true, messageId: data?.id ?? '' };
  } catch (err) {
    logger.error('email', 'send failed:', { error: err instanceof Error ? err.message : String(err) });
    return {
      ok: false,
      reason: 'send_failed',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * نتيجة الإرسال — اتحاد مميز حسب اصطلاح AGENTS.md (القابل للتضييق بلا
 * إكراه): not_configured (بيئة بلا مفتاح — متوقع في التطوير) منفصل
 * عن send_failed (فشل فعلي من المزود مع رسالته).
 */
export type EmailSendResult =
  | { ok: true; messageId: string }
  | { ok: false; reason: 'not_configured' | 'send_failed'; error?: string };
