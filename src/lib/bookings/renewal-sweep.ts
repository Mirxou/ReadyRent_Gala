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
import { logger, errorMessage } from "@/lib/logger";
import { algiersTodayISO, shiftDate } from "@/lib/date";

/** أفق النظر: تجديد الدورة قبل نهايتها بهذا عدد الأيام. */
const RENEW_AHEAD_DAYS = 3;

/** سعة دفعة المسح — بلوغها يعني مرشحات مؤجلة لكل تِك لاحق. */
const SWEEP_BATCH_SIZE = 50;

export interface RenewalSweepSummary {
  scanned: number;
  created: number;
  charged: number;
  insufficient: number;
  errors: number;
}

/** أفق النظر بتقويم الجزائر (PHASE-D2): اليوم الجزائري + N أيام —
 *  لا حدود ليلية UTC (algiersTodayISO هو المصدر الموحّد لحد اليوم). */
function renewalHorizon(): string {
  return shiftDate(algiersTodayISO(), RENEW_AHEAD_DAYS);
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
    const horizon = renewalHorizon();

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
      take: SWEEP_BATCH_SIZE,
    });
    summary.scanned = candidates.length;

    // PHASE-D2: تنبيه البتر — بلوغ سعة الدفعة يعني أن مسحاً لاحقاً
    // سيُجّد المرشحات الباقية؛ لو تكرر فالمسح لا يلحق بالمعدل.
    if (candidates.length === SWEEP_BATCH_SIZE) {
      logger.warn(
        "scheduler/renewal-sweep",
        `renewal batch hit capacity (${SWEEP_BATCH_SIZE}) — renewals deferred to next tick`,
        { capacity: SWEEP_BATCH_SIZE, horizon }
      );
    }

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
        logger.error('scheduler/renewal-sweep', `فشل مرشح ${c.id}`, { error: errorMessage(e) });
        summary.errors++;
      }
    }
  } catch (err) {
    logger.error('scheduler/renewal-sweep', 'فشل المسح', { error: err instanceof Error ? err.message : String(err) });
    summary.errors++;
  }

  return summary;
}
