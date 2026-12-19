// ═══════════════════════════════════════════════════════════════
// STANDARD — Canonical Arabic status-label maps (single source)
// Previously spread across 6+ copies with divergent keys/wording:
// the UI booking map was missing "overdue" so late bookings leaked
// raw English behind the scenes; payout "pending" had two wordings.
// Every caller re-exports or imports from here.
// ═══════════════════════════════════════════════════════════════

/** حالات الحجز — تشمل overdue (كانت غائبة عن خريطة الواجهة). */
export const BOOKING_STATUS_LABELS_AR: Record<string, string> = {
  pending: "بانتظار التأكيد",
  confirmed: "مؤكّد",
  active: "قيد التنفيذ",
  overdue: "متأخر",
  completed: "مكتمل",
  cancelled: "ملغى",
};

/** حالات النزاعات (العدالة). */
export const DISPUTE_STATUS_LABELS_AR: Record<string, string> = {
  filed: "مودع",
  under_review: "قيد المراجعة",
  mediation: "وساطة العدالة",
  appealed: "استئناف",
  resolved: "محسوم",
  closed: "مغلق",
};

/** حالات طلبات السحب — «pending» موحّدة (كانت «قيد الانتظار» للإدارة
 *  و«قيد المراجعة» للبائع لنفس الحالة). */
export const PAYOUT_STATUS_LABELS_AR: Record<string, string> = {
  pending: "قيد الانتظار",
  approved: "معتمد",
  paid: "مدفوع",
  rejected: "مرفوض",
};
