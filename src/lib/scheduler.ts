// ═══════════════════════════════════════════════════════════════
// STANDARD — Background Scheduler (GRAFT: كراء بلا همّ P0)
// Started once from instrumentation.ts register(). Sweeps late
// returns every 30s. Guards against double-start (dev hot reload)
// and against running inside the production build phase.
// ═══════════════════════════════════════════════════════════════

import { logger } from "@/lib/logger";

const SWEEP_INTERVAL_MS = 30_000;
const RENEWAL_SWEEP_INTERVAL_MS = 5 * 60_000; // الكراء المتكرر (درس PayRent)

interface SchedulerGlobal {
  __trustEngineSweepTimer?: ReturnType<typeof setInterval>;
  __renewalSweepTimer?: ReturnType<typeof setInterval>;
}

const g = globalThis as typeof globalThis & SchedulerGlobal;

export function startScheduler(): void {
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  if (g.__trustEngineSweepTimer) return; // already running

  g.__trustEngineSweepTimer = setInterval(async () => {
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
  }, SWEEP_INTERVAL_MS);

  // كنسة التجديد التلقائي للكراء المتكرر (درس PayRent) — كل 5 دقائق
  g.__renewalSweepTimer = setInterval(async () => {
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
  }, RENEWAL_SWEEP_INTERVAL_MS);

  // رايات الإقلاع تشخيصية — logger.info (تُكتم في الإنتاج حيث MIN_LEVEL=error
  // والصحة تُراقب عبر /api/health) توحيداً للمفردات على lib/logger.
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
