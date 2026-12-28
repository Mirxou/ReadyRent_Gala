/** Shared types for the STANDARD SPA views. */


/** إعادة تصدير نوعي فقط (يُمحى عند الترجمة — لا كود خادم في حزم العميل). */
export type { SessionUser } from "@/lib/session";

export interface Category {
  id: string;
  nameAr: string;
  slug: string;
  productCount: number;
}

export interface CatalogProduct {
  id: string;
  nameAr: string;
  description: string | null;
  pricePerDay: number;
  depositAmount: number;
  primaryImage: string | null;
  locationName: string | null;
  isAvailable: boolean;
  rating: number;
  trustScore: number;
  isPremium: boolean;
  isVerified: boolean;
  listingType: string;
  sizeOptions: unknown[];
  colorOptions: unknown[];
  category: { id: string; nameAr: string; slug: string } | null;
  vendor: { id: string; nameAr: string; isVerified: boolean; rating: number } | null;
  inWishlist: boolean;
}

export interface CatalogData {
  categories: Category[];
  products: CatalogProduct[];
}

export interface BookingItem {
  id: string;
  productName: string | null;
  productImage: string | null;
  startDate: string | null;
  endDate: string | null;
  totalPrice: number;
  status: string;
  escrowStatus: string;
  quantity: number;
  size: string | null;
  color: string | null;
  createdAt: string;
  /* ── حقول دورة الحياة المنقولة من القديم ── */
  paidAmount: number;
  depositAmount: number;
  paymentStatus: string | null;
  notes: string | null;
  contract: { id: string; status: string; signedAt: string | null } | null;
  canCancel: boolean;
  refundPercent: number;
  hasReviewed: boolean;
  /* ── الكراء المتكرر (درس PayRent) — حقول اختيارية من GET /api/bookings ── */
  recurrence?: string;
  renewalsLeft?: number;
  cyclePrice?: number;
  autoRenew?: boolean;
  parentBookingId?: string | null;
  hasRenewalChild?: boolean;
  // H4 (Phase H): التأمين — الخادم يعيده أصلاً (GET /api/bookings)؛
  // التصريح هنا يُشغّل شارة «مؤمَّن» وزر «تقديم مطالبة تأمين»
  hasInsurance: boolean;
}

export interface WalletTransaction {
  id: string;
  type: string;
  typeLabel: string;
  amount: number;
  note: string | null;
  referenceId: string | null;
  createdAt: string;
}

// E2 (Phase E): طلبات سحب المحفظة — حالة التنفيذ قابلة للتتبّع من المحفظة
export interface WalletWithdrawRequest {
  id: string;
  amount: number;
  method: string;
  status: string;
  statusLabelAr: string;
  adminNote: string | null;
  transferRef: string | null;
  withdrawDeadline: string;
  createdAt: string;
}

export interface WalletData {
  walletBalance: number;
  trustScore: number;
  escrowHeld: number;
  activeEscrowCount: number;
  transactions: WalletTransaction[];
  withdrawRequests: WalletWithdrawRequest[];
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

/* ── الباقات ── */
export interface BundleItem {
  id: string;
  nameAr: string;
  primaryImage: string | null;
  pricePerDay: number;
  listingType: string;
  categoryName: string | null;
}

export interface Bundle {
  id: string;
  nameAr: string;
  descriptionAr: string | null;
  discountPercentage: number;
  totalPrice: number;
  validDays: number;
  image: string | null;
  includes: { nameAr?: string; label?: string }[];
  items: BundleItem[];
}

/* ── الدليل المحلي ── */
export interface GuideCategory {
  id: string;
  nameAr: string;
  slug: string;
  serviceCount: number;
}

export interface GuideService {
  id: string;
  nameAr: string;
  city: string | null;
  rating: number;
  reviewCount: number;
  priceRange: string | null;
  imageUrl: string | null;
  descriptionAr: string | null;
  phone: string | null;
  whatsapp: string | null;
  isVerified: boolean;
  featured: boolean;
  category: { id: string; nameAr: string; slug: string } | null;
}

export interface Artisan {
  id: string;
  nameAr: string;
  specialtyAr: string | null;
  rating: number;
  location: string | null;
  avatar: string | null;
  bioAr: string | null;
  isVerified: boolean;
  trustScore: number;
  completedOrders: number;
  specialties: string[];
  responseTime: string | null;
}

/* ── العدالة والنزاعات ── */
export interface DisputeMessageItem {
  id: string;
  type: string;
  message: string;
  createdAt: string;
  isMine: boolean;
}

export interface DisputeItem {
  id: string;
  title: string | null;
  description: string | null;
  claimType: string;
  claimLabel: string;
  status: string;
  statusLabel: string;
  claimedAmount: number;
  bookingRef: string | null;
  createdAt: string;
  updatedAt: string;
  messages: DisputeMessageItem[];
}

export interface LedgerCase {
  id: string;
  claimLabel: string;
  description: string | null;
  claimedAmount: number;
  resolvedAt: string;
  verdict: string;
}

/* ── الهوية والتزكية ── */
export interface IdentityVerificationInfo {
  status: string;
  aiScore: number;
  approvalCount: number;
  requiredApprovals: number;
  createdAt: string;
  /** ملاحظات الفحص الذكي (VLM) — تظهر عند توفرها */
  aiFindings?: string[];
  /** سبب الرفض إن وجد (آلي أو مجتمعي) */
  rejectionReason?: string | null;
}

export interface CommunityMember {
  id: string;
  name: string;
  trustScore: number;
  isVerified: boolean;
  role: string;
  vouchedByMe: boolean;
}

export interface QueueApplicant {
  id: string;
  applicantName: string;
  aiScore: number;
  approvalCount: number;
  requiredApprovals: number;
}

/* ── نبض النظام ── */
export interface RevenueEntry {
  id: string;
  source: string;
  amount: number;
  rate: number | null;
  note: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  action: string;
  target: string | null;
  createdAt: string;
}

export interface SystemStats {
  users: number;
  products: number;
  bookings: number;
  disputes: number;
  vouches: number;
  branches: number;
  /** VICTORY-V2: للإدارة فقط — تقسيم H-1 يحذفها من رد الزائر
   *  (غائبة فعلاً في اللكة JSON)، فالواجهة تعاملها كقيمة مفقودة. */
  totalRevenue?: number;
  revenueBySource?: { commission: number; subscription: number; insurance: number };
  uptimeLabel: string;
}

/* ── البائعون ── */
export interface VendorItem {
  id: string;
  nameAr: string;
  descriptionAr: string | null;
  city: string | null;
  location: string | null;
  rating: number;
  trustScore: number;
  productsCount: number;
  totalSales: number;
  logo: string | null;
  isVerified: boolean;
  joinedDate: string | null;
}

/* ── الاشتراكات والتأمين ── */
export interface SubscriptionPlanItem {
  id: string;
  planId: string;
  nameAr: string;
  price: number;
  bookingsLimit: number;
  features: string[];
}

export interface InsurancePlanItem {
  id: string;
  nameAr: string;
  price: number;
  coverageAr: string | null;
}

export interface MyPlanItem {
  id: string;
  planNameAr: string;
  status: string;
  endDate: string | null;
}

/* ── المدونة ── */
export interface BlogPostItem {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  imageUrl: string | null;
  category: string | null;
  readTime: number | null;
  authorName: string | null;
  createdAt: string;
}


/* ── العقود ── */
export interface ContractListItem {
  id: string;
  bookingId: string;
  productName: string | null;
  startDate: string | null;
  endDate: string | null;
  totalPrice: number;
  bookingStatus: string;
  status: string;
  statusAr: string;
  signedAt: string | null;
  hasHash: boolean;
  renterName: string | null;
  vendorName: string | null;
  viewerRole: string;
  canSign: boolean;
  createdAt: string;
}

export interface ContractParty {
  role: string;
  name: string;
  email: string;
  signed?: boolean;
  signedAt?: string;
  ipAddress?: string;
}

/** التوقيع الحقيقي — يُسجّل على الخادم (ليس مجرد رسم) */
/**
 * فكّ حِمل التوقيع من الحقل الخام بتحقق كامل (موالمة parseEvidence في
 * disputes-view): typeof لكل حقل إلزامي، والاختيارية تقبل قيمها فقط —
 * بلا قصّ أعمى من JSON القاعدة. null عند أي انحراف.
 */
export function parseSignatureData(raw: string | null): ContractSignatureData | null {
  if (!raw || !raw.startsWith("{")) return null;
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof p.signerId !== "string" ||
      typeof p.signerEmail !== "string" ||
      typeof p.signedAt !== "string" ||
      typeof p.ip !== "string"
    ) {
      return null;
    }
    const out: ContractSignatureData = {
      signerId: p.signerId,
      signerEmail: p.signerEmail,
      signedAt: p.signedAt,
      ip: p.ip,
    };
    if (typeof p.drawnSignature === "string" || p.drawnSignature === null) {
      out.drawnSignature = p.drawnSignature;
    }
    if (p.signatureType === "drawn" || p.signatureType === "typed") {
      out.signatureType = p.signatureType;
    }
    if (typeof p.typedName === "string" || p.typedName === null) {
      out.typedName = p.typedName;
    }
    return out;
  } catch {
    return null;
  }
}

export interface ContractSignatureData {
  signerId: string;
  signerEmail: string;
  signedAt: string;
  ip: string;
  /** توقيع اليد المرسوم (PNG data URL) من لوحة الرسم عند إبرام العقد */
  drawnSignature?: string | null;
  /** طريقة التوقيع: رسم باليد أو كتابة حقيقية (الطريقتان معًا) */
  signatureType?: "drawn" | "typed";
  /** الاسم المكتوب في وضع «التوقيع الحقيقي المكتوب» */
  typedName?: string | null;
}

export interface ContractDetail {
  id: string;
  bookingId: string;
  status: string;
  isFinalized: boolean;
  terms: string | null;
  contractHash: string | null;
  verified: boolean | null;
  parties: ContractParty[];
  renterSignature: string | null;
  signedAt: string | null;
  createdAt: string;
  booking: {
    id: string;
    productName: string | null;
    startDate: string | null;
    endDate: string | null;
    totalPrice: number;
  };
}

/* ── التقييمات ── */
export interface ReviewItem {
  id: string;
  reviewerName: string;
  rating: number;
  comment: string | null;
  isVerified: boolean;
  createdAt: string;
}
