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

/** الإدارة الحصرية (admin فقط — أدنى من الطاقم أدنى سلمياً من الإدارة). */
export function isAdmin(role: string | null | undefined): boolean {
  return role === "admin";
}

export function isStaff(role: string | null | undefined): boolean {
  return (STAFF_ROLES as readonly string[]).includes(role ?? "");
}

/** Type guard: قيمة دخل مجهولة أدوار صالحة؟ — يمنع إضافة دور مستقبلاً من أن يُقبل بصمت. */
export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** حارس البائع الصريح — يستبدل المكرر role === "vendor" في منتجات admin وغيرها. */
export function isVendor(role: string | null | undefined): boolean {
  return role === "vendor";
}

export function canManageCatalog(role: string | null | undefined): boolean {
  return (CATALOG_MANAGER_ROLES as readonly string[]).includes(role ?? "");
}

/** منطقة البائع (لوحة البائع/KYB/محاسبة/طلبات السحب) — البائع أو الإدارة. */
export function canManageVendorArea(role: string | null | undefined): boolean {
  return role === "vendor" || role === "admin";
}

/** منطقة البائع كمصفوفة قابلة للنشر في requireRole (بوابة admin/البائع). */
export const VENDOR_AREA_ROLES = ["vendor", "admin"] as const;
