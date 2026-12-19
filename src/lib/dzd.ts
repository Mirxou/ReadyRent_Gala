// ═══════════════════════════════════════════════════════════════
// STANDARD — Canonical DZD formatter (single source of truth)
// Pure, client-safe, no I/O. Re-exported by src/lib/escrow.ts and
// src/views/types.ts; ~26 former inline `toLocaleString("ar-DZ")`
// sites in server messages now call this directly. Rendering is
// whatever this runtime's ar-DZ ICU produces (dot-grouped digits
// in Node) — one place to change if the grouping convention moves.
// ═══════════════════════════════════════════════════════════════

/** تنسيق مبلغ بالدينار الجزائري — النسخة الموحّدة الوحيدة. */
export function formatDZD(amount: number | null | undefined): string {
  const value = Math.round(amount ?? 0);
  return `${value.toLocaleString("ar-DZ")} دج`;
}
