// ═══════════════════════════════════════════════════════════════
// STANDARD — Background Scheduler (GRAFT: كراء بلا همّ P0)
// Started once from instrumentation.ts register(). Sweeps late
// returns every 30s. Guards against double-start (dev hot reload)
// and against running inside the production build phase.
// ═══════════════════════════════════════════════════════════════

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
        // eslint-disable-next-line no-console
        console.log(
          `[late-sweep] overdue=${summary.newlyOverdue} accrued=${summary.accrued} ` +
            `warnings=${summary.warningsSent} errors=${summary.errors}`
        );
      }
    } catch (err) {
      console.error('[late-sweep] failed:', err);
    }
  }, SWEEP_INTERVAL_MS);

  // كنسة التجديد التلقائي للكراء المتكرر (درس PayRent) — كل 5 دقائق
  g.__renewalSweepTimer = setInterval(async () => {
    try {
      const { runRenewalSweep } = await import('./bookings/renewal-sweep');
      const summary = await runRenewalSweep();
      if (summary.created || summary.errors) {
        // eslint-disable-next-line no-console
        console.log(
          `[renewal-sweep] scanned=${summary.scanned} created=${summary.created} ` +
            `charged=${summary.charged} insufficient=${summary.insufficient} errors=${summary.errors}`
        );
      }
    } catch (err) {
      console.error('[renewal-sweep] failed:', err);
    }
  }, RENEWAL_SWEEP_INTERVAL_MS);

  // eslint-disable-next-line no-console
  console.log('[scheduler] trust-engine late sweep started (every 30s)');
  // eslint-disable-next-line no-console
  console.log('[scheduler] recurring-rental renewal sweep started (every 5m)');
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
