// ═══════════════════════════════════════════════════════════════
// STANDARD — كنسة التجديد التلقائي للكراء المتكرر (درس PayRent)
// تُستدعى من scheduler.ts كل 5 دقائق: لكل كراء متكرر بـ autoRenew
// قرب نهاية دوره (≤ 3 أيام) ولم تُنشأ دورته التالية بعد → إنشاء
// الدورة التالية + تحصيلها فوراً من المحفظة عبر نواة السداد نفسها
// (renewBookingCycle). إن قصُر الرصيد تبقى الدورة pending مع إشعار —
// المستأجر يسدد من /pay بعد شحن المحفظة (لا دورة تُفقد).
// ═══════════════════════════════════════════════════════════════
import { db } from "@/lib/db";
import { renewBookingCycle } from "@/lib/bookings/booking-core";
import { logger } from "@/lib/logger";

/** أفق النظر: تجديد الدورة قبل نهايتها بهذا عدد الأيام. */
const RENEW_AHEAD_DAYS = 3;

export interface RenewalSweepSummary {
  scanned: number;
  created: number;
  charged: number;
  insufficient: number;
  errors: number;
}

function todayPlusDays(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function runRenewalSweep(): Promise<RenewalSweepSummary> {
  const summary: RenewalSweepSummary = {
    scanned: 0,
    created: 0,
    charged: 0,
    insufficient: 0,
    errors: 0,
  };

  try {
    const horizon = todayPlusDays(RENEW_AHEAD_DAYS);

    // الكراء المتكرر الجارِ بتجديد تلقائي قرب نهاية دورته
    const candidates = await db.booking.findMany({
      where: {
        recurrence: { in: ["weekly", "monthly"] },
        autoRenew: true,
        renewalsLeft: { gt: 0 },
        status: { in: ["confirmed", "active"] },
        endDate: { not: null, lte: horizon },
        parentBookingId: null, // نجدّد الدورة الحالية فقط لا سلاسل معلقة
      },
      select: { id: true, userId: true },
      take: 50,
    });
    summary.scanned = candidates.length;

    for (const c of candidates) {
      try {
        // حارس التفرد داخل renewBookingCycle (فحص الابن) يمنع الازدواج
        // حتى لو تغيّر الشرط أعلاه مستقبلاً
        const outcome = await renewBookingCycle(c.userId!, c.id);
        if (outcome.ok) {
          summary.created++;
          if (outcome.payment?.ok) summary.charged++;
          else summary.insufficient++;
        }
      } catch (e) {
        logger.error('renewal-sweep', `فشل مرشح ${c.id}`, { error: e instanceof Error ? e.message : String(e) });
        summary.errors++;
      }
    }
  } catch (err) {
    logger.error('renewal-sweep', 'فشل المسح', { error: err instanceof Error ? err.message : String(err) });
    summary.errors++;
  }

  return summary;
}
