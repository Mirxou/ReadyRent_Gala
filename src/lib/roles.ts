// ═══════════════════════════════════════════════════════════════
// STANDARD — Canonical role constants & guards (single source)
// Previously ~45 scattered magic strings; the recurring guards
// ("admin"+"staff" double-checks, catalog triple-checks) are now
// named helpers so a future role rename touches ONE file.
// ═══════════════════════════════════════════════════════════════

export const ROLES = ["customer", "vendor", "admin", "staff"] as const;
export type Role = (typeof ROLES)[number];

/** الدوران الإداريان (بوابات لوحة المدير/التحليلات/النزاعات). */
export const STAFF_ROLES = ["admin", "staff"] as const;

/** من يدير الكتالوج: الطاقم الإداري + البائع صاحب المتجر. */
export const CATALOG_MANAGER_ROLES = ["admin", "staff", "vendor"] as const;

export function isStaff(role: string | null | undefined): boolean {
  return role === "admin" || role === "staff";
}

export function canManageCatalog(role: string | null | undefined): boolean {
  return role === "admin" || role === "staff" || role === "vendor";
}
