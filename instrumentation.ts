// ═══════════════════════════════════════════════════════════════
// STANDARD — Next.js Instrumentation Hook (P2-31 fix)
// Runs ONCE when the Next.js server starts (before any request is served).
// Used to fail fast on missing critical env vars.
// See: https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation
// ═══════════════════════════════════════════════════════════════

export async function register() {
  // Only run on the server (not in the Edge runtime or during build SSG)
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { runStartupChecks } = await import('@/lib/startup-checks');
    try {
      runStartupChecks();
      // eslint-disable-next-line no-console
      console.log('[Startup] All critical env vars present.');

      // SEC-DB-LEAK (P0-1): تنظيف الجلسات المنتهية عند الإقلاع — تقليل
      // البصمة الحساسة في ملف القاعدة (كل جلسة قديمة هي باب دخول محتمل
      // إن سُرِب الملف). التنظيف الدوري يظل من مسارات الحذف الفردية.
      const { db, ensureSqliteHardening } = await import('@/lib/db');
      // انتظار تصليد SQLite صراحة (WAL/busy_timeout) قبل أول مسار DB حقيقي
      // — ترتيب الإقلاع معلن بدل fire-and-forget ضمني عند الاستيراد.
      await ensureSqliteHardening();
      await db.session
        .deleteMany({ where: { expiresAt: { lt: new Date() } } })
        .then((r) => {
          // eslint-disable-next-line no-console
          if (r.count > 0) console.log(`[Startup] Purged ${r.count} expired session(s).`);
        })
        .catch(() => {});

      // GRAFT: escrow-trust-engine — start the late-return sweep (every 30s).
      // Idempotent + build-phase guarded inside startScheduler().
      const { startScheduler } = await import('@/lib/scheduler');
      startScheduler();
    } catch (err) {
      console.error('[Startup] FATAL:', err);
      // In dev: log the error but keep running so the developer can fix it
      // and reload. In production: exit so the container restarts with the
      // error visible in logs.
      if (process.env.NODE_ENV === 'production') {
        process.exit(1);
      }
    }
  }
}
