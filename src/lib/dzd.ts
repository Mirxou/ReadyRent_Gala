// ═══════════════════════════════════════════════════════════════
// STANDARD — Canonical DZD formatter (single source of truth)
// Pure, client-safe, no I/O. Every consumer imports this directly
// (server messages, views, shared components — no re-export shims
// anywhere). Rendering is whatever this runtime's ar-DZ ICU
// produces (dot-grouped digits in Node) — one place to change if
// the grouping convention moves.
// ═══════════════════════════════════════════════════════════════

/** تنسيق مبلغ بالدينار الجزائري — النسخة الموحّدة الوحيدة. */
export function formatDZD(amount: number | null | undefined): string {
  const value = Math.round(amount ?? 0);
  return `${value.toLocaleString("ar-DZ")} دج`;
}
