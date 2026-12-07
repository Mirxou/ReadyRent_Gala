/** Shared types for the STANDARD.Rent SPA views. */

export interface SessionUser {
  id: string;
  email: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
  trustScore: number;
  walletBalance: number;
  isVerified: boolean;
}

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

export interface WalletData {
  walletBalance: number;
  trustScore: number;
  escrowHeld: number;
  activeEscrowCount: number;
  transactions: WalletTransaction[];
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export const STATUS_LABELS: Record<string, string> = {
  pending: "بانتظار التأكيد",
  confirmed: "مؤكّد",
  active: "قيد التنفيذ",
  completed: "مكتمل",
  cancelled: "ملغى",
};

export const ESCROW_LABELS: Record<string, string> = {
  none: "بدون ضمان",
  held: "محتجز في الضمان",
  released: "تم التفرج",
  refunded: "تم الاسترداد",
};

export const formatDZD = (n: number) => `${n.toLocaleString("ar-DZ")} دج`;
