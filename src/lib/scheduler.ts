// ═══════════════════════════════════════════════════════════════
// STANDARD — Background Scheduler (GRAFT: كراء بلا همّ P0)
// Started once from instrumentation.ts register(). Sweeps late
// returns every 30s. Guards against double-start (dev hot reload)
// and against running inside the production build phase.
//
// PHASE-D2 — حارس التداخل (Overlap Guard): setInterval لا ينتظر
// انتهاء الـcallback — لو أخذ المسح أكثر من فترته (DB بطيء، IO
// متزاحم) تراكمت نسخ متزامنة على نفس الذاكرة. الحارس راية
// in-flight لكل مسح مع try/finally: التِك الجديد يُتخطى نظيفاً
// مع warn (مسموح في الإنتاج عبر القائمة البيضاء التشغيلية D1)
// والراية تُرفع حتماً حتى عند الفشل — لا قفل يتستر على المسار.
// ═══════════════════════════════════════════════════════════════

import { logger } from "@/lib/logger";

const SWEEP_INTERVAL_MS = 30_000;
const RENEWAL_SWEEP_INTERVAL_MS = 5 * 60_000; // الكراء المتكرر (درس PayRent)

interface SchedulerGlobal {
  __trustEngineSweepTimer?: ReturnType<typeof setInterval>;
  __renewalSweepTimer?: ReturnType<typeof setInterval>;
}

const g = globalThis as typeof globalThis & SchedulerGlobal;

/** مصنع حارس تداخل لمسح واحد — راية in-flight بtry/finally.
 *  يُصدَّر للوحدة الاختبارية (D4) بلا حاجة لإطلاق مؤقّتات حقيقية. */
export function createSweepGuard(
  name: string
): (fn: () => Promise<void>) => Promise<void> {
  let inFlight = false;
  return async (fn: () => Promise<void>): Promise<void> => {
    if (inFlight) {
      logger.warn(
        "scheduler",
        `sweep "${name}" still in flight — tick skipped (previous run exceeded its interval)`,
        { sweep: name }
      );
      return;
    }
    inFlight = true;
    try {
      await fn();
    } finally {
      inFlight = false;
    }
  };
}

// حارس كل مسح — حالة وحدة مستقلة لكل منهما (لا تداخل عابر للمسوحات)
const guardLateSweep = createSweepGuard("late-sweep");
const guardRenewalSweep = createSweepGuard("renewal-sweep");

export function startScheduler(): void {
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  if (g.__trustEngineSweepTimer) return; // already running

  g.__trustEngineSweepTimer = setInterval(() => {
    void guardLateSweep(async () => {
      try {
        const { runLateCheck } = await import('./bookings/late-check');
        const summary = await runLateCheck();
        if (summary.newlyOverdue || summary.warningsSent || summary.errors) {
          logger.info(
            "scheduler/late-sweep",
            `overdue=${summary.newlyOverdue} accrued=${summary.accrued} ` +
              `warnings=${summary.warningsSent} errors=${summary.errors}`
          );
        }
      } catch (err) {
        logger.error("scheduler/late-sweep", "فشل المسح المتأخر", { error: err instanceof Error ? err.message : String(err) });
      }
    });
  }, SWEEP_INTERVAL_MS);

  // كنسة التجديد التلقائي للكراء المتكرر (درس PayRent) — كل 5 دقائق
  g.__renewalSweepTimer = setInterval(() => {
    void guardRenewalSweep(async () => {
      try {
        const { runRenewalSweep } = await import('./bookings/renewal-sweep');
        const summary = await runRenewalSweep();
        if (summary.created || summary.errors) {
          logger.info(
            "scheduler/renewal-sweep",
            `scanned=${summary.scanned} created=${summary.created} ` +
              `charged=${summary.charged} insufficient=${summary.insufficient} errors=${summary.errors}`
          );
        }
      } catch (err) {
        logger.error("scheduler/renewal-sweep", "فشل مسح التجديد", { error: err instanceof Error ? err.message : String(err) });
      }
    });
  }, RENEWAL_SWEEP_INTERVAL_MS);

  // رايات الإقلاع — PHASE-D1: السياق التشغيلي "scheduler" ضمن
  // القائمة البيضاء فيصلك إقلاع المسوحات في سجلات الإنتاج فعلاً.
  logger.info("scheduler", "trust-engine late sweep started (every 30s)");
  logger.info("scheduler", "recurring-rental renewal sweep started (every 5m)");
}

export function stopScheduler(): void {
  if (g.__trustEngineSweepTimer) {
    clearInterval(g.__trustEngineSweepTimer);
    g.__trustEngineSweepTimer = undefined;
  }
  if (g.__renewalSweepTimer) {
    clearInterval(g.__renewalSweepTimer);
    g.__renewalSweepTimer = undefined;
  }
}
