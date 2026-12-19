// ═══════════════════════════════════════════════════════════════
// STANDARD — Canonical DZD formatter (single source of truth)
// Pure, client-safe, no I/O. Re-exported by src/lib/escrow.ts and
// src/views/types.ts. Locale unified on "ar-DZ" — the dominant
// convention (41 inline call sites already render ar-DZ; the two
// stray copies used fr-DZ, making the same amount render with
// different grouping on screen vs ledger emails).
// ═══════════════════════════════════════════════════════════════

/** تنسيق مبلغ بالدينار الجزائري — النسخة الموحّدة الوحيدة. */
export function formatDZD(amount: number | null | undefined): string {
  const value = Math.round(amount ?? 0);
  return `${value.toLocaleString("ar-DZ")} دج`;
}
