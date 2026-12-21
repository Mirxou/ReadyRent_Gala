// ═══════════════════════════════════════════════════════════════
// STANDARD — Email Service (Resend)
// Gracefully handles missing RESEND_API_KEY — logs warning instead of crashing
// ═══════════════════════════════════════════════════════════════

import { Resend } from "resend";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

if (!resend) {
  console.warn(
    '[EMAIL] RESEND_API_KEY not set — emails will be logged but not sent.'
  );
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
    console.warn(
      '[EMAIL] RESEND_API_KEY not set — email not sent:',
      subject,
      '→',
      to
    );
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

    console.warn('[EMAIL] Sent:', subject, '→', to, '| ID:', data?.id);
    return { ok: true, messageId: data?.id ?? '' };
  } catch (err) {
    console.error('[EMAIL] Failed:', err);
    return {
      ok: false,
      reason: 'send_failed',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * نتيجة الإرسال — اتحاد مميز حسباصطلاح AGENTS.md AGENTS.md (القابل للتضييق بلا
 * إكراه): not_configured (بيئة بلا مفتاح — متوقع في التطوير) منفصل
 * عن send_failed (فشل فعلي من المزود مع رسالته).
 */
export type EmailSendResult =
  | { ok: true; messageId: string }
  | { ok: false; reason: 'not_configured' | 'send_failed'; error?: string };
