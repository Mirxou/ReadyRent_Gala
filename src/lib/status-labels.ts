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

/** أسماء الأدوار بالعربية — كانت مكرّرة في dashboard-view وsystem-view
 *  وثلاثية شرطية منحرفة في identity-view. */
export const ROLE_LABELS_AR: Record<string, string> = {
  customer: "زبون",
  vendor: "بائع",
  admin: "مدير",
  staff: "طاقم",
};

/** حالات العقود — كانت في views/types.ts ثم نسخة منحرفة داخل
 *  contracts/route.ts (expired = «منتهي (ملغى)»). */
export const CONTRACT_STATUS_LABELS_AR: Record<string, string> = {
  draft: "مسودة بانتظار التوقيع",
  signed: "موقّع",
  finalized: "مُصاغ ومُبرم",
  expired: "منتهي",
};

/** حالات المراجعات. */
export const REVIEW_STATUS_LABELS_AR: Record<string, string> = {
  pending: "قيد المراجعة",
  approved: "معتمد",
  rejected: "مرفوض",
};

/** حالات الضمان. */
export const ESCROW_LABELS_AR: Record<string, string> = {
  none: "بدون ضمان",
  held: "محتجز في الضمان",
  released: "تم التفرج",
  refunded: "تم الاسترداد",
};

/** حالات توثيق الكيان (KYB) — كانت منفّرقة بين لوحة البائع (kyb-panel)
 *  وطابور الإدارة (kyb-admin-queue) بنفس الحالة كلمتان مختلفتان:
 *  pending «قيد المراجعة» للبائع و«بانتظار القرار» للإدارة، وadmin_review
 *  «قيد المراجعة الإشرافية» للبائع و«قيد المراجعة» للإدارة. الصيغة هنا
 *  هي صيغة لوحة البائع (الملاك) — طابور الإدارة يشترك بها الآن. */
export const KYB_STATUS_LABELS_AR: Record<string, string> = {
  none: "غير مقدَّم",
  pending: "قيد المراجعة",
  admin_review: "قيد المراجعة الإشرافية",
  verified: "كيان موثّق",
  rejected: "مرفوض",
  ai_rejected: "مرفوض آلياً (جودة الوثائق)",
};
