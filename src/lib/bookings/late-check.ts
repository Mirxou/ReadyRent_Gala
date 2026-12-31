// ═══════════════════════════════════════════════════════════════
// STANDARD — Late-Return Sweep (GRAFT: كراء بلا همّ P0)
// One pass, idempotent, safe to run on an interval:
//   1. confirmed/active bookings past endDate → status "overdue",
//      late fee rate frozen (30% of daily price), first pass sends
//      the ONE-TIME warning email ("fees now eat your deposit").
//   2. already-overdue bookings keep accruing, capped at depositHeld.
// The customer is never silently charged — the warning comes first.
// ═══════════════════════════════════════════════════════════════

import { db } from "@/lib/db";
import { computeDepositHeld, computeLateFeePerDay, daysLateFrom } from "@/lib/payments/escrow";
import { SWEEP_TRACKED_STATUSES, SWEEP_CLAIM_STATUSES } from "@/lib/bookings/state-machines";
import { formatDZD } from "@/lib/dzd";
import { queueEmail, renderEmailHtml } from "../email-outbox";
import { escapeHtml } from "@/lib/escape-html";
import { logger, errorMessage } from "@/lib/logger";

export interface LateCheckSummary {
  newlyOverdue: number;
  accrued: number;
  warningsSent: number;
  errors: number;
}

export async function runLateCheck(now = new Date()): Promise<LateCheckSummary> {
  const summary: LateCheckSummary = {
    newlyOverdue: 0,
    accrued: 0,
    warningsSent: 0,
    errors: 0,
  };

  // Anything rented, escrow-funded, and past its end date.
  // A2: قائمة الحالات المستهدفة مصدرها state-machines (المصدر الوحيد)
  const candidates = await db.booking.findMany({
    where: {
      status: { in: [...SWEEP_TRACKED_STATUSES] },
      escrowStatus: 'held',
    },
    include: {
      product: { select: { pricePerDay: true, depositAmount: true, nameAr: true } },
      user: { select: { email: true } },
    },
  });

  for (const booking of candidates) {
    const late = daysLateFrom(booking.endDate, now);
    if (late === 0) continue;

    try {
      const productPricePerDay = Number(booking.product?.pricePerDay ?? 0); // Number(): درع Phase L (bigint على PG)

      // نفس قاعدة الإنشاء/السداد — المصدر الموحد بدل القاعدة المنحرفة
      const depositHeld = computeDepositHeld(
        Number(booking.product?.depositAmount ?? 0),
        Number(booking.totalPrice)
      );
      const lateFeePerDay = computeLateFeePerDay(productPricePerDay);

      const wasOverdue = booking.status === 'overdue';

      // استحواذ CAS: الوسم شرطي بstatus المؤهل — إن أُلغي الحجز
      // بين القراءة القديمة والكتابة فالكتابة تعود 0 ونتخطى (لا إحياء
      // لحجز ملغى إلى overdue بحالة غير قابلة للفك). المصدر: state-machines.
      const claimed = await db.booking.updateMany({
        where: { id: booking.id, status: { in: [...SWEEP_CLAIM_STATUSES] } },
        data: { status: 'overdue' },
      });
      if (claimed.count === 0) {
        // تغيرت الحالة أثناء الجولة (إلغاء/تحرير) — الحجز ليس مسؤوليتنا هنا
        continue;
      }

      if (!wasOverdue) summary.newlyOverdue += 1;
      else summary.accrued += 1;

      // One-shot human warning BEFORE fees bite. Never sent twice.
      // Guard = emailLog lookup (kind+bookingId) — idempotent across
      // restarts; the scheduler runs every 30s so a local flag would
      // be lost (and a hardcoded false re-spams on every pass).
      // PHASE-L حصيلة التدقيق: الحارس check-then-insert تنافسي — دورتان
      // متقاطعتان ترسلان تحذيراً مزدوجاً (شوهد 786 صفاً مكرراً في db الحية
      // قبل فرض UNIQUE(booking_id, kind)). القيد الفريد هو الحارس النهائي:
      // تسليم P2002 هنا = "أرسلها نداء آخر قبلنا" — تجاهل آمن وليس خطأ.
      const alreadyWarned = await db.emailLog.findFirst({
        where: { bookingId: booking.id, kind: 'LATE_WARNING' },
        select: { id: true },
      });
      if (!alreadyWarned && booking.user?.email) {
        try {
        // F2 (Phase F): اسم المنتج ديناميكي من قاعدة البيانات (يُدخله
        // البائع) — يُهرَّب قبل دسّه في قالب البريد (حقن HTML مخزَّن مغلَق)
        const safeProductName = escapeHtml(
          booking.productName ?? booking.product?.nameAr ?? 'منتج'
        );
        await queueEmail({
          to: booking.user.email,
          kind: 'LATE_WARNING',
          bookingId: booking.id,
          userId: booking.userId,
          subject: `⚠️ تأخير في الإرجاع — ${safeProductName}`,
          html: renderEmailHtml(
            'تأخير في إرجاع المنتج',
            `<p>لم يتم إرجاع <strong>${safeProductName}</strong> في الموعد المحدد.</p>
             <p>بدأت غرامة التأخير تُحتسب بمعدل <strong>${formatDZD(lateFeePerDay)} / يوم</strong>،
             وسيتم الخصم مباشرة من وديعتك المحتجزة (${formatDZD(depositHeld)}).</p>
             <p>أقصى ما يمكن خصمه هو قيمة الوديعة كاملة. يرجى التواصل مع التاجر لإرجاع المنتج في أقرب وقت.</p>`
          ),
        });
        await db.notification.create({
          data: {
            userId: booking.userId ?? '',
            type: 'financial',
            title: 'تأخير في الإرجاع',
            message: `بدأت غرامة التأخير (${formatDZD(lateFeePerDay)}/يوم) تُخصم من وديعتك المحتجزة.`,
          },
        });
        summary.warningsSent += 1;
        } catch (e) {
          // P2002 = UNIQUE(booking_id, kind) رفضه: نداء cron آخر أرسل التحذير
          // أولاً — التكرار ممنوع بالتصميم، فتجاهل آمن. أي خطأ آخر يُعاد
          // إلى الحارس الخارجي (سجل + عدّاد أخطاء).
          if ((e as { code?: string })?.code !== 'P2002') throw e;
        }
      }
    } catch (e) {
      logger.error('late-sweep', `فشل حجز ${booking.id}`, { error: errorMessage(e) });
      summary.errors += 1;
    }
  }

  return summary;
}
