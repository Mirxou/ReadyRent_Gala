"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Store,
  Package,
  ClipboardList,
  Banknote,
  Lock,
  Star,
  RefreshCw,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  XCircle,
  PlayCircle,
  Power,
  Wallet,
  Pencil,
  Plus,
  Trash2,
  Landmark,
  Percent,
  Repeat,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { cn } from "@/lib/utils";
import { formatDZD } from "@/lib/payments/dzd";
import { KybPanel } from "./vendor/kyb-panel";

/**
 * لوحة عمل البائع/الكاشير — مساحة مستقلة عمّا يراه الزبون:
 * إحصائيات المتجر، الطلبات الواردة (مع إجراءات الكاشير: تأكيد/تشغيل/
 * إتمام/إلغاء)، وإدارة إتاحة المنتجات.
 */

interface VendorOrder {
  id: string;
  productName: string | null;
  customer: string;
  startDate: string | null;
  endDate: string | null;
  totalPrice: number;
  status: string;
  statusAr: string;
  escrowStatus: string;
  hasInsurance: boolean;
  quantity: number;
  createdAt: string;
}

interface VendorProduct {
  id: string;
  nameAr: string | null;
  pricePerDay: number;
  isAvailable: boolean;
  rating: number;
  listingType: string;
  categoryName: string | null;
  primaryImage: string | null;
}

/* ── تصنيفات الكتالوج العام (لتعبئة نموذج المنتج) ── */
interface CatalogCategoryOption {
  id: string;
  nameAr: string;
  slug: string;
}

/** تفاصيل المنتج المملوءة من GET /api/products/admin/[id] */
interface AdminProductDetail {
  id: string;
  name: string;
  nameAr: string;
  description: string | null;
  pricePerDay: number;
  depositAmount: number;
  primaryImage: string | null;
  locationName: string | null;
  listingType: string;
  isAvailable: boolean;
  categoryId: string;
  images: unknown[];
}

interface DashboardPayload {
  vendor: {
    id: string;
    nameAr: string;
    name: string;
    city: string | null;
    rating: number;
    trustScore: number;
    commissionRate: number | null;
    isVerified: boolean;
  };
  stats: {
    totalProducts: number;
    activeProducts: number;
    totalBookings: number;
    activeBookings: number;
    completedBookings: number;
    revenue: number;
    escrowHeld: number;
    avgProductRating: number;
  };
  orders: VendorOrder[];
  products: VendorProduct[];
}

/* ── طلبات سحب الأرباح (منقول من محرّك القديم) ── */
interface PayoutRequestItem {
  id: string;
  amount: number;
  method: string | null;
  methodLabelAr: string;
  accountName: string | null;
  accountNumber: string | null;
  status: string;
  statusLabelAr: string;
  adminNote: string | null;
  transferRef: string | null;
  processedAt: string | null;
  createdAt: string;
}

interface PayoutsPayload {
  vendor: { id: string; nameAr: string };
  balance: {
    earned: number;
    committed: number;
    available: number;
    withdrawn: number;
    pendingRequests: number;
  };
  walletBalance: number;
  minPayout: number;
  maxPayout: number;
  methods: { id: string; labelAr: string }[];
  requests: PayoutRequestItem[];
}

/* ── وحدة المحاسبة (درس DoorLoop: عمق B2B محاسبي) — GET /api/vendors/accounting/report ── */
interface AccountingReport {
  generatedAt: string;
  vendor: { id: string; name: string; commissionRate: number };
  summary: {
    completedOrders: number;
    grossRevenue: number;
    netRevenue: number;
    commissionPaid: number;
    avgOrderValue: number;
    escrowHeldNow: number;
    inFlightOrders: number;
    pendingValue: number;
    recurringActiveCount: number;
    recurringProjectedRent: number;
  };
  monthly: { month: string; orders: number; gross: number; net: number; commission: number }[];
  topProducts: { name: string; orders: number; gross: number; net: number; commission: number }[];
  recentOrders: {
    id: string;
    productName: string | null;
    startDate: string | null;
    endDate: string | null;
    recurrence: string;
    gross: number;
    commission: number;
    net: number;
    feePayer: string | null;
  }[];
}

const statusStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  confirmed: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  active: "border-sovereign-gold/40 bg-sovereign-gold/10 text-sovereign-gold",
  completed: "border-white/20 bg-white/5 text-white/60",
  cancelled: "border-red-400/30 bg-red-400/10 text-red-300",
};

const payoutStatusStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  approved: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  paid: "border-sovereign-gold/40 bg-sovereign-gold/10 text-sovereign-gold",
  rejected: "border-red-400/30 bg-red-400/10 text-red-300",
};

const PAYOUT_METHOD_HINTS: Record<string, string> = {
  ccp: "رقم الحساب البريدي: بين 8 و 20 رقماً",
  baridimob: "رقم RIP (باريدي موب): 20 رقماً",
  rib: "رقم RIB البنكي: 20 رقماً",
};

const escrowLabels: Record<string, string> = {
  none: "بدون ضمان",
  held: "ضمان محتجز",
  released: "ضمان مُفرج",
  refunded: "ضمان مسترد",
};

const NEXT_ACTIONS: Record<string, { status: string; label: string; icon: React.ElementType; tone: string }[]> = {
  pending: [
    { status: "confirmed", label: "تأكيد الطلب", icon: CheckCircle2, tone: "primary" },
    { status: "cancelled", label: "إلغاء", icon: XCircle, tone: "ghost" },
  ],
  confirmed: [
    { status: "active", label: "بدء التسليم", icon: PlayCircle, tone: "primary" },
    { status: "cancelled", label: "إلغاء", icon: XCircle, tone: "ghost" },
  ],
  active: [
    { status: "completed", label: "إتمام + إفراج الضمان", icon: CheckCircle2, tone: "primary" },
    { status: "cancelled", label: "إلغاء + استرداد", icon: XCircle, tone: "ghost" },
  ],
};

export function VendorView({
  session,
  refreshKey,
}: {
  session: { role: string; email: string } | null;
  refreshKey: number;
}) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);

  // ── وحدة المحاسبة — تقرير أرباح مستقل يُجلب بالتوازي ──
  const [accounting, setAccounting] = useState<AccountingReport | null>(null);
  const [accountingLoading, setAccountingLoading] = useState(true);

  // ── إدارة منتجات المتجر (إضافة/تعديل/حذف) — النموذج مُستخرج إلى ProductFormDialog ──
  const [productDialogOpen, setProductDialogOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [productFlash, setProductFlash] = useState<string | null>(null);
  const [productError, setProductError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/vendors/dashboard")
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error ?? "خطأ");
        setData(payload);
        setError(null);
      })
      .catch((e: Error) => {
        setError(e.message || "تعذّر تحميل لوحة البائع — حاول مجدداً");
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  // ── تحميل تقرير المحاسبة — 403 لغير البائع/المدير ⇒ تخطٍّ صامت ──
  const loadAccounting = useCallback(() => {
    fetch("/api/vendors/accounting/report")
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) {
          setAccounting(null);
          return;
        }
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error ?? "خطأ");
        setAccounting(payload as AccountingReport);
      })
      .catch(() => {
        setAccounting(null);
      })
      .finally(() => {
        setAccountingLoading(false);
      });
  }, []);

  useEffect(() => {
    loadAccounting();
  }, [loadAccounting, refreshKey]);

  const postVendorDashboardAction = useCallback(
    async (body: Record<string, unknown>, busy: (id: string | null) => void) => {
      try {
        const res = await fetch("/api/vendors/dashboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = await res.json().catch(() => null);
        if (!res.ok) {
          setError(payload?.error ?? "تعذّر تنفيذ الإجراء");
          return;
        }
        setError(null);
        load(); // إعادة تحميل كاملة (إحصائيات + طلبات + منتجات)
      } catch {
        setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
      } finally {
        busy(null);
      }
    },
    [load]
  );

  // الحوار مُستخرج إلى ProductFormDialog (نهاية الملف) — الأب يحمل حالة الفتح فقط
  const handleProductSaved = useCallback(
    (nameAr: string, isEdit: boolean) => {
      setProductDialogOpen(false);
      setEditingProductId(null);
      setProductFlash(
        isEdit ? `تم تحديث «${nameAr}» بنجاح` : `تمت إضافة «${nameAr}» إلى متجرك بنجاح`
      );
      load(); // إعادة تحميل كاملة (إحصائيات + منتجات)
    },
    [load]
  );

  // حذف منتج — تأكيد عربي ثم DELETE (409 من الخادم عند حجوزات نشطة)
  const deleteProduct = async (id: string) => {
    if (!window.confirm("حذف هذا المنتج نهائياً من متجرك؟ لا يمكن التراجع عن الحذف.")) {
      return;
    }
    setDeletingProductId(id);
    setProductError(null);
    setProductFlash(null);
    try {
      const res = await fetch(`/api/products/admin/${id}`, { method: "DELETE" });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setProductError(payload?.error ?? "تعذّر حذف المنتج");
        return;
      }
      setProductFlash("تم حذف المنتج من المتجر");
      load();
    } catch {
      setProductError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setDeletingProductId(null);
    }
  };

  if (loading) {
    return (
      <section aria-label="لوحة البائع" className="w-full max-w-5xl space-y-4">
        <Skeleton className="h-28 w-full rounded-[32px]" />
        <Skeleton className="h-40 w-full rounded-[32px]" />
        <Skeleton className="h-64 w-full rounded-[32px]" />
      </section>
    );
  }

  if (error && !data) {
    return (
      <section aria-label="لوحة البائع" className="flex w-full max-w-3xl flex-col items-center gap-4 py-16">
        <AlertCircle className="h-10 w-10 text-red-400" />
        <p className="text-center text-sm font-bold text-white/60">{error}</p>
        <p className="text-[11px] text-white/35">
          {session?.role === "admin"
            ? "أنت في وضع الإشراف — لا يوجد متجر مرتبط مباشرة بحسابك."
            : "سجّل الدخول بحساب بائع (vendor@standard.dz)."}
        </p>
        <SovereignButton variant="secondary" size="sm" onClick={() => { setLoading(true); load(); }}>
          <RefreshCw className="h-4 w-4" />
          إعادة المحاولة
        </SovereignButton>
      </section>
    );
  }

  if (!data) return null;

  const { vendor, stats, orders, products } = data;

  const statCards = [
    { icon: Package, label: "منتجات المتجر", value: `${stats.activeProducts} / ${stats.totalProducts}` },
    { icon: ClipboardList, label: "طلبات نشطة", value: `${stats.activeBookings} / ${stats.totalBookings}` },
    { icon: Banknote, label: "إيرادات مكتملة", value: formatDZD(stats.revenue) },
    { icon: Lock, label: "ضمان محتجز", value: formatDZD(stats.escrowHeld) },
    { icon: Star, label: "تقييم المنتجات", value: `${stats.avgProductRating.toFixed(1)} / 5` },
    { icon: TrendingUp, label: "درجة ثقة المتجر", value: `${vendor.trustScore} / 100` },
  ];

  return (
    <section aria-label="لوحة عمل البائع" className="w-full max-w-5xl space-y-6">
      {/* ── رأس المتجر ── */}
      <GlassPanel
        variant="obsidian"
        gradientBorder
        className="w-full rounded-[40px] border-sovereign-gold/25 bg-sovereign-obsidian/90"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
              <Store className="h-6 w-6 text-sovereign-gold" />
            </div>
            <div className="text-right">
              <h1 className="text-xl font-black tracking-tight text-white">
                <span className="text-sovereign-gold">{vendor.nameAr}</span>
              </h1>
              <p className="text-[11px] font-bold text-white/40">
                مساحة عمل البائع · الكاشير{vendor.city ? ` · ${vendor.city}` : ""}
                {vendor.isVerified ? " · متجر موثّق" : ""}
              </p>
            </div>
          </div>
          <button
            onClick={() => { setLoading(true); load(); setAccountingLoading(true); loadAccounting(); }}
            aria-label="تحديث لوحة البائع"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-white/50 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        {/* ── الإحصائيات ── */}
        <div className="grid grid-cols-2 gap-3 px-6 pb-6 md:grid-cols-3">
          {statCards.map((s) => (
            <div
              key={s.label}
              className="flex flex-col items-center gap-1.5 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 text-center"
            >
              <s.icon className="h-4 w-4 text-sovereign-gold" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                {s.label}
              </span>
              <span className="text-base font-black text-white">{s.value}</span>
            </div>
          ))}
        </div>
      </GlassPanel>

      {error && (
        <p className="flex items-center justify-center gap-2 rounded-2xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-center text-xs font-bold text-red-300">
          <AlertCircle className="h-4 w-4" />
          {error}
        </p>
      )}

      {/* ── وحدة المحاسبة (درس DoorLoop: عمق B2B محاسبي) — بعد الإحصائيات وقبل الطلبات ── */}
      {accountingLoading ? (
        <Skeleton className="h-72 w-full rounded-[32px]" />
      ) : accounting ? (
        <VendorAccounting report={accounting} />
      ) : null}

      {/* ── توثيق الكيان التجاري KYB — بوابة السحب للمتجر الموثّق ── */}
      <KybPanel refreshKey={refreshKey} />

      {/* ── الطلبات الواردة (عمل الكاشير) ── */}
      <div className="space-y-3">
        <h2 className="flex items-center gap-3 text-lg font-black text-white">
          <ClipboardList className="h-5 w-5 text-sovereign-gold" />
          طلبات المتجر
          <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
            {orders.length}
          </span>
        </h2>

        {orders.length === 0 ? (
          <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-8 text-center text-sm font-bold text-white/40">
            لا طلبات واردة بعد — عندما يحجز زبون منتجاً من متجرك سيظهر هنا فوراً.
          </p>
        ) : (
          <ul className="max-h-96 space-y-3 overflow-y-auto" role="list">
            {orders.map((o) => (
              <li
                key={o.id}
                className="rounded-[24px] border border-white/10 bg-white/[0.03] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-right">
                    <p className="text-sm font-black text-white">
                      {o.productName ?? "منتج"}
                      {o.quantity > 1 && (
                        <span className="me-2 text-[11px] font-bold text-white/40">
                          ×{o.quantity}
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] font-bold text-white/40">
                      الزبون: {o.customer}
                      {o.startDate && o.endDate ? ` · ${o.startDate} ← ${o.endDate}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black text-sovereign-gold">
                      {formatDZD(o.totalPrice)}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-3 py-1 text-[10px] font-black",
                        statusStyle[o.status] ?? "border-white/20 bg-white/5 text-white/60"
                      )}
                    >
                      {o.statusAr}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-3">
                  <span className="flex items-center gap-1.5 text-[10px] font-bold text-white/35">
                    <Lock className="h-3 w-3" />
                    {escrowLabels[o.escrowStatus] ?? o.escrowStatus}
                    {o.hasInsurance && " · مؤمَّن"}
                  </span>

                  <div className="flex flex-wrap gap-2">
                    {(NEXT_ACTIONS[o.status] ?? []).map((a) => (
                      <SovereignButton
                        key={a.status + a.label}
                        variant={a.tone as "primary" | "ghost"}
                        size="sm"
                        disabled={busyOrderId === o.id}
                        onClick={() => {
                          setBusyOrderId(o.id);
                          void postVendorDashboardAction(
                            { action: "booking-status", bookingId: o.id, status: a.status },
                            setBusyOrderId
                          );
                        }}
                      >
                        {busyOrderId === o.id ? (
                          <RefreshCw className="h-4 w-4 animate-spin" />
                        ) : (
                          <a.icon className="h-4 w-4" />
                        )}
                        {a.label}
                      </SovereignButton>
                    ))}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ── سحب الأرباح (المحرك المالي للبائع) — مُستخرج ── */}
      <PayoutsPanel refreshKey={refreshKey} />

      {/* ── طابور إشراف تقييمات منتجات المتجر — مُستخرج ── */}
      <ReviewsModeration refreshKey={refreshKey} />

      {/* ── منتجات المتجر (إتاحة + إضافة/تعديل/حذف) ── */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 text-lg font-black text-white">
            <Package className="h-5 w-5 text-sovereign-gold" />
            منتجات المتجر
            <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
              {products.length}
            </span>
          </h2>
          <SovereignButton
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingProductId(null);
              setProductDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            إضافة منتج
          </SovereignButton>
        </div>

        {productFlash && (
          <p className="flex items-center justify-between gap-2 rounded-[24px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-bold text-emerald-300">
            {productFlash}
            <button
              onClick={() => setProductFlash(null)}
              aria-label="إغلاق الرسالة"
              className="shrink-0 text-emerald-300/60 hover:text-emerald-200"
            >
              <XCircle className="h-4 w-4" />
            </button>
          </p>
        )}

        {productError && (
          <p className="flex items-center justify-between gap-2 rounded-[24px] border border-red-400/30 bg-red-400/10 px-4 py-3 text-xs font-bold text-red-300">
            {productError}
            <button
              onClick={() => setProductError(null)}
              aria-label="إغلاق رسالة الخطأ"
              className="shrink-0 text-red-300/60 hover:text-red-200"
            >
              <XCircle className="h-4 w-4" />
            </button>
          </p>
        )}

        <ul className="max-h-96 space-y-2 overflow-y-auto" role="list">
          {products.map((p) => (
            <li
              key={p.id}
              className={cn(
                "flex flex-wrap items-center justify-between gap-3 rounded-[20px] border p-4 transition",
                p.isAvailable
                  ? "border-white/10 bg-white/[0.03]"
                  : "border-red-400/20 bg-red-400/5"
              )}
            >
              <div className="text-right">
                <p className="text-sm font-bold text-white">
                  {p.nameAr ?? "منتج"}
                  {p.categoryName && (
                    <span className="me-2 text-[11px] font-bold text-white/35">
                      {p.categoryName}
                    </span>
                  )}
                </p>
                <p className="text-[11px] font-bold text-white/40">
                  {formatDZD(p.pricePerDay)} / يوم · تقييم {p.rating.toFixed(1)}
                  {p.listingType === "sale" ? " · للبيع" : " · للإيجار"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SovereignButton
                  variant={p.isAvailable ? "secondary" : "primary"}
                  size="sm"
                  disabled={busyProductId === p.id || deletingProductId === p.id}
                  onClick={() => {
                    setBusyProductId(p.id);
                    void postVendorDashboardAction(
                      { action: "toggle-product", productId: p.id },
                      setBusyProductId
                    );
                  }}
                >
                  {busyProductId === p.id ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Power className="h-4 w-4" />
                  )}
                  {p.isAvailable ? "إيقاف العرض" : "إتاحة للعرض"}
                </SovereignButton>
                <SovereignButton
                  variant="ghost"
                  size="sm"
                  disabled={busyProductId === p.id || deletingProductId === p.id}
                  onClick={() => {
                    setEditingProductId(p.id);
                    setProductDialogOpen(true);
                  }}
                >
                  <Pencil className="h-4 w-4" />
                  تعديل
                </SovereignButton>
                <SovereignButton
                  variant="danger"
                  size="sm"
                  disabled={busyProductId === p.id || deletingProductId === p.id}
                  onClick={() => void deleteProduct(p.id)}
                >
                  {deletingProductId === p.id ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  حذف
                </SovereignButton>
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* ── حوار إضافة/تعديل منتج — مُستخرج؛ يُركَّب فقط عند الفتح لضمان بداية نظيفة ── */}
      {productDialogOpen && (
        <ProductFormDialog
          open
          editingProductId={editingProductId}
          onOpenChange={(o) => {
            setProductDialogOpen(o);
            if (!o) setEditingProductId(null);
          }}
          onSaved={handleProductSaved}
        />
      )}
    </section>
  );
}

/* ══ وحدة المحاسبة — تقارير الأرباح (درس DoorLoop: عمق B2B محاسبي) ══════
 * تُعرض فقط عند توفر التقرير (جلسات البائع/المدير — 403 ⇒ تخطٍّ صامت).
 * الملخص + الشهري (12 شهراً) + أعلى المنتجات + آخر الطلبات المكتملة.
 * ════════════════════════════════════════════════════════════════════ */
function VendorAccounting({ report }: { report: AccountingReport }) {
  const { summary, monthly, topProducts, recentOrders, vendor } = report;

  const summaryCards = [
    {
      icon: TrendingUp,
      label: "صافي الأرباح",
      value: formatDZD(summary.netRevenue),
      gold: true,
    },
    { icon: Banknote, label: "إجمالي الإيرادات", value: formatDZD(summary.grossRevenue) },
    { icon: Percent, label: "عمولات المنصة", value: formatDZD(summary.commissionPaid) },
    { icon: ClipboardList, label: "متوسط قيمة الطلب", value: formatDZD(summary.avgOrderValue) },
    { icon: Lock, label: "ضمان محتجز حالياً", value: formatDZD(summary.escrowHeldNow) },
  ];

  return (
    <GlassPanel
      variant="obsidian"
      gradientBorder
      className="w-full rounded-[40px] border-sovereign-gold/25 bg-sovereign-obsidian/90"
    >
      <div className="space-y-5 p-6">
        {/* ── الترويسة ── */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 text-lg font-black text-white">
            <Landmark className="h-5 w-5 text-sovereign-gold" />
            المحاسبة — تقارير الأرباح
          </h2>
          <p className="text-[10px] font-bold text-white/35">
            {vendor.name} · عمولة المنصة {vendor.commissionRate}% · أُنشئ في{" "}
            {new Date(report.generatedAt).toLocaleString("ar-DZ")}
          </p>
        </div>

        {/* ── بطاقات الملخص (شبكة متجاوبة: 1 ← 2 ← 4 أعمدة) ── */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {summaryCards.map((s) => (
            <div
              key={s.label}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-[24px] border p-4 text-center",
                s.gold
                  ? "border-sovereign-gold/30 bg-sovereign-gold/5"
                  : "border-white/10 bg-white/[0.03]"
              )}
            >
              <s.icon className="h-4 w-4 text-sovereign-gold" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                {s.label}
              </span>
              <span
                className={cn(
                  "text-sm font-black",
                  s.gold ? "text-sovereign-gold" : "text-white"
                )}
              >
                {s.value}
              </span>
            </div>
          ))}

          {/* الكراء المتكرر الجارِ — بطاقة تقدير الدورات القادمة (درس PayRent) */}
          {summary.recurringActiveCount > 0 && (
            <div className="flex flex-col items-center gap-1.5 rounded-[24px] border border-sovereign-gold/30 bg-sovereign-gold/5 p-4 text-center">
              <Repeat className="h-4 w-4 text-sovereign-gold" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                كراء متكرر جارٍ
              </span>
              <span className="text-sm font-black text-white">
                {summary.recurringActiveCount} عقد
              </span>
              <span className="text-[9px] font-bold text-sovereign-gold/80">
                تقدير الكراء القادم {formatDZD(summary.recurringProjectedRent)}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* ── الشهري (آخر 12 شهراً) ── */}
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
              <TrendingUp className="h-3.5 w-3.5 text-sovereign-gold" />
              الأداء الشهري (12 شهراً)
            </h3>
            <div className="max-h-64 overflow-y-auto rounded-[24px] border border-white/10 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-sovereign-gold/30 [&::-webkit-scrollbar-track]:bg-transparent">
              <table className="w-full text-right text-[11px] font-bold">
                <thead className="sticky top-0 bg-sovereign-black text-[9px] font-black uppercase tracking-[0.15em] text-white/40">
                  <tr>
                    <th className="px-3 py-2">الشهر</th>
                    <th className="px-3 py-2">طلبات</th>
                    <th className="px-3 py-2">إيرادات</th>
                    <th className="px-3 py-2">صافٍ</th>
                  </tr>
                </thead>
                <tbody>
                  {monthly.map((m) => (
                    <tr key={m.month} className="border-t border-white/5">
                      <td dir="ltr" className="px-3 py-2 text-right text-white/55">
                        {m.month}
                      </td>
                      <td className="px-3 py-2 text-white/70">{m.orders || "—"}</td>
                      <td className="px-3 py-2 text-white/80">{formatDZD(m.gross)}</td>
                      <td className="px-3 py-2 font-black text-sovereign-gold">
                        {formatDZD(m.net)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── أعلى المنتجات ربحاً ── */}
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
              <Star className="h-3.5 w-3.5 text-sovereign-gold" />
              أعلى المنتجات ربحاً
            </h3>
            {topProducts.length === 0 ? (
              <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
                لا مبيعات مكتملة بعد — ستظهر المنتجات الأعلى صافياً هنا بعد أول تحرير ضمان.
              </p>
            ) : (
              <ul className="max-h-64 space-y-2 overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-sovereign-gold/30 [&::-webkit-scrollbar-track]:bg-transparent" role="list">
                {topProducts.map((p, i) => (
                  <li
                    key={`${p.name}-${i}`}
                    className="flex items-center justify-between gap-3 rounded-[20px] border border-white/10 bg-white/[0.03] p-3 text-[11px]"
                  >
                    <p className="truncate font-black text-white/85" title={p.name}>
                      {p.name}
                    </p>
                    <p className="shrink-0 font-bold text-white/40">
                      {p.orders} طلب ·{" "}
                      <span className="font-black text-sovereign-gold">
                        {formatDZD(p.net)}
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ── آخر الطلبات المكتملة ── */}
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
            <ClipboardList className="h-3.5 w-3.5 text-sovereign-gold" />
            آخر الطلبات المكتملة ({recentOrders.length})
          </h3>
          {recentOrders.length === 0 ? (
            <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
              لا طلبات مكتملة بعد — تُحتسب الأرباح عند تحرير الضمان (مادة 17).
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto rounded-[24px] border border-white/10 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-sovereign-gold/30 [&::-webkit-scrollbar-track]:bg-transparent">
              <table className="w-full text-right text-[11px] font-bold">
                <thead className="sticky top-0 bg-sovereign-black text-[9px] font-black uppercase tracking-[0.15em] text-white/40">
                  <tr>
                    <th className="px-3 py-2">المنتج</th>
                    <th className="px-3 py-2">الفترة</th>
                    <th className="px-3 py-2">الإجمالي</th>
                    <th className="px-3 py-2">الصافي</th>
                    <th className="px-3 py-2">النوع</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((o) => (
                    <tr key={o.id} className="border-t border-white/5">
                      <td className="max-w-32 truncate px-3 py-2 font-black text-white/85" title={o.productName ?? undefined}>
                        {o.productName ?? "منتج"}
                      </td>
                      <td dir="ltr" className="px-3 py-2 text-right text-white/50">
                        {o.startDate ?? "—"} ← {o.endDate ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-white/80">{formatDZD(o.gross)}</td>
                      <td className="px-3 py-2 font-black text-sovereign-gold">
                        {formatDZD(o.net)}
                      </td>
                      <td className="px-3 py-2">
                        {o.recurrence && o.recurrence !== "none" ? (
                          <span className="flex w-fit items-center gap-1 rounded-full border border-sovereign-gold/40 bg-sovereign-gold/10 px-2 py-0.5 text-[9px] font-black text-sovereign-gold">
                            <Repeat className="h-2.5 w-2.5" />
                            متكرر
                          </span>
                        ) : (
                          <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[9px] font-black text-white/45">
                            عادي
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </GlassPanel>
  );
}


/* ══ وحدة سحب الأرباح — مُستخرجة (المحرك المالي للبائع) ══════
 * الرصيد المتاح + نموذج طلب سحب جديد + سجل الطلبات؛ جلب مستقل يُعاد عند refreshKey.
 * ════════════════════════════════════════════════════════════════════════ */
function PayoutsPanel({ refreshKey }: { refreshKey: number }) {
  const [payouts, setPayouts] = useState<PayoutsPayload | null>(null);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [payoutFlash, setPayoutFlash] = useState<string | null>(null);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutMethod, setPayoutMethod] = useState("ccp");
  const [payoutDestination, setPayoutDestination] = useState("");
  const [payoutSubmitting, setPayoutSubmitting] = useState(false);

  const loadPayouts = useCallback(() => {
    // ملاحظة: لا setState متزامن هنا — المؤشر يبدأ true من useState
    // (قاعدة set-state-in-effect) وينتهي في finally
    fetch("/api/vendors/payout-requests")
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error ?? "خطأ");
        setPayouts(payload);
        setPayoutError(null);
      })
      .catch((e: Error) => {
        setPayoutError(e.message || "تعذّر تحميل طلبات السحب — حاول مجدداً");
      })
      .finally(() => {
        setPayoutsLoading(false);
      });
  }, []);

  useEffect(() => {
    loadPayouts();
  }, [loadPayouts, refreshKey]);

  const submitPayout = async () => {
    setPayoutError(null);
    setPayoutFlash(null);
    const amount = Number(payoutAmount);
    if (!Number.isInteger(amount) || amount <= 0) {
      setPayoutError("أدخل مبلغاً صحيحاً بالدينار");
      return;
    }
    if (!payoutDestination.trim()) {
      setPayoutError("وجهة السحب (رقم الحساب) مطلوبة");
      return;
    }
    setPayoutSubmitting(true);
    try {
      const res = await fetch("/api/vendors/payout-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          method: payoutMethod,
          destination: payoutDestination,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setPayoutError(payload?.error ?? "تعذّر إنشاء طلب السحب");
        return;
      }
      setPayoutFlash(
        `تم استلام طلب السحب بقيمة ${formatDZD(payload?.request?.amount ?? amount)} — سيتمّت مراجعته وتحويله من قبل الإدارة.`
      );
      setPayoutAmount("");
      setPayoutDestination("");
      loadPayouts();
    } catch {
      setPayoutError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setPayoutSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      <h2 className="flex items-center gap-3 text-lg font-black text-white">
        <Banknote className="h-5 w-5 text-sovereign-gold" />
        سحب الأرباح
        <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
          {payouts?.requests.length ?? 0}
        </span>
      </h2>

      {payoutFlash && (
        <p className="flex items-center justify-between gap-2 rounded-[24px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-bold text-emerald-300">
          {payoutFlash}
          <button
            onClick={() => setPayoutFlash(null)}
            aria-label="إغلاق الرسالة"
            className="shrink-0 text-emerald-300/60 hover:text-emerald-200"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </p>
      )}

      {payoutError && (
        <p className="flex items-center justify-between gap-2 rounded-[24px] border border-red-400/30 bg-red-400/10 px-4 py-3 text-xs font-bold text-red-300">
          {payoutError}
          <button
            onClick={() => setPayoutError(null)}
            aria-label="إغلاق رسالة الخطأ"
            className="shrink-0 text-red-300/60 hover:text-red-200"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </p>
      )}

      {payoutsLoading ? (
        <Skeleton className="h-48 w-full rounded-[24px]" />
      ) : payouts ? (
        <>
          {/* بطاقة الرصيد المتاح */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            <div className="col-span-2 flex flex-col items-center justify-center gap-1.5 rounded-[24px] border border-sovereign-gold/30 bg-sovereign-gold/5 p-4 text-center md:col-span-1 lg:col-span-2">
              <Banknote className="h-4 w-4 text-sovereign-gold" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                المتاح للسحب
              </span>
              <span className="text-lg font-black text-sovereign-gold">
                {formatDZD(payouts.balance.available)}
              </span>
              <span className="text-[9px] font-bold text-white/35">
                من مكتسب {formatDZD(payouts.balance.earned)} − ملتزم {formatDZD(payouts.balance.committed)}
              </span>
            </div>
            {[
              {
                icon: Wallet,
                label: "رصيد المحفظة",
                value: formatDZD(payouts.walletBalance),
              },
              {
                icon: TrendingUp,
                label: "مسحوب فعلاً",
                value: formatDZD(payouts.balance.withdrawn),
              },
              {
                icon: ClipboardList,
                label: "طلبات معلّقة",
                value: `${payouts.balance.pendingRequests}`,
              },
            ].map((s) => (
              <div
                key={s.label}
                className="flex flex-col items-center gap-1.5 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 text-center"
              >
                <s.icon className="h-4 w-4 text-sovereign-gold" />
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                  {s.label}
                </span>
                <span className="text-sm font-black text-white">{s.value}</span>
              </div>
            ))}
          </div>

          {/* نموذج طلب السحب */}
          <div className="space-y-3 rounded-[24px] border border-white/10 bg-white/[0.03] p-4">
            <p className="text-[11px] font-black text-white/70">
              طلب سحب جديد
              <span className="me-2 font-bold text-white/35">
                (الحد الأدنى {formatDZD(payouts.minPayout)})
              </span>
            </p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="payout-amount" className="text-[11px] font-black text-white/60">
                  المبلغ (دج)
                </Label>
                <Input
                  id="payout-amount"
                  type="number"
                  dir="ltr"
                  inputMode="numeric"
                  min={payouts.minPayout}
                  max={payouts.maxPayout}
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  aria-label="مبلغ السحب"
                  className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-black text-white/60">طريقة السحب</Label>
                <Select value={payoutMethod} onValueChange={setPayoutMethod} dir="rtl">
                  <SelectTrigger className="h-11 w-full rounded-xl border-white/10 bg-white/5 text-right text-xs text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {payouts.methods.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.labelAr}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="payout-destination" className="text-[11px] font-black text-white/60">
                  رقم الحساب (الوجهة)
                </Label>
                <Input
                  id="payout-destination"
                  dir="ltr"
                  inputMode="numeric"
                  value={payoutDestination}
                  onChange={(e) => setPayoutDestination(e.target.value)}
                  aria-label="رقم حساب وجهة السحب"
                  placeholder="مثال: 00123456789012345678"
                  className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[10px] font-bold text-white/35">
                {PAYOUT_METHOD_HINTS[payoutMethod] ?? "CCP: بين 8 و 20 رقماً"}
              </p>
              <SovereignButton
                variant="primary"
                size="sm"
                disabled={payoutSubmitting || payouts.balance.available < payouts.minPayout}
                isLoading={payoutSubmitting}
                onClick={() => void submitPayout()}
              >
                <Banknote className="h-4 w-4" />
                إرسال طلب السحب
              </SovereignButton>
            </div>
            {payouts.balance.available < payouts.minPayout && (
              <p className="text-[10px] font-bold text-amber-300/70">
                المتاح للسحب حالياً أقل من الحد الأدنى — أكمل طلبات مؤكدة لرفع رصيدك المكتسب.
              </p>
            )}
          </div>

          {/* سجل طلباتي */}
          {payouts.requests.length === 0 ? (
            <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
              لا طلبات سحب بعد — أرباحك المكتسبة من تحرير الضمان تظهر كمتاح للسحب هنا.
            </p>
          ) : (
            <ul className="max-h-96 space-y-2 overflow-y-auto" role="list">
              {payouts.requests.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-white/10 bg-white/[0.03] p-4"
                >
                  <div className="text-right">
                    <p className="text-sm font-black text-sovereign-gold">
                      {formatDZD(r.amount)}
                    </p>
                    <p className="text-[11px] font-bold text-white/40">
                      {r.methodLabelAr}
                      {r.accountNumber && ` · ${r.accountNumber}`}
                    </p>
                    <p className="text-[10px] font-bold text-white/35">
                      {new Date(r.createdAt).toLocaleDateString("ar-DZ")}
                      {r.adminNote && ` · ملاحظة الإدارة: ${r.adminNote}`}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "rounded-full border px-3 py-1 text-[10px] font-black",
                      payoutStatusStyle[r.status] ?? "border-white/20 bg-white/5 text-white/60"
                    )}
                  >
                    {r.statusLabelAr}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
          تعذّر تحميل حالة السحب — اضغط تحديث أعلى اللوحة.
        </p>
      )}
    </div>
  );
}

/* ══ وحدة إشراف التقييمات — مُستخرجة (جسر /admin/reviews من القديم) ══════
 * طابور تقييمات منتجات هذا البائع بانتظار الاعتماد؛ الاعتماد/الرفض يُحدّث متوسط المنتج خادمياً.
 * ═══════════════════════════════════════════════════════════════════════════ */
function ReviewsModeration({ refreshKey }: { refreshKey: number }) {
  const [pendingReviews, setPendingReviews] = useState<
    { id: string; reviewerName: string | null; rating: number; comment: string | null; createdAt: string; productName: string }[]
  >([]);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);
  const [reviewsFlash, setReviewsFlash] = useState<string | null>(null);

  const loadPendingReviews = useCallback(() => {
    fetch("/api/reviews?status=pending")
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error ?? "خطأ");
        setPendingReviews(payload.reviews ?? []);
      })
      .catch(() => {
        setPendingReviews([]);
      })
      .finally(() => {
        setReviewsLoading(false);
      });
  }, []);

  useEffect(() => {
    loadPendingReviews();
  }, [loadPendingReviews, refreshKey]);

  const moderateReview = async (reviewId: string, action: "approve" | "reject") => {
    setReviewBusyId(reviewId);
    try {
      const res = await fetch(`/api/reviews/${reviewId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "تعذّر تنفيذ الإجراء");
      setPendingReviews((prev) => prev.filter((r) => r.id !== reviewId));
      setReviewsFlash(
        action === "approve"
          ? "اُعتمد التقييم — سيظهر على صفحة المنتج وأُعيد حساب المتوسط."
          : "رُفض التقييم — لن يظهر للعملاء."
      );
    } catch (e) {
      setReviewsFlash(e instanceof Error ? e.message : "تعذّر تنفيذ الإجراء");
    } finally {
      setReviewBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      <h2 className="flex items-center gap-3 text-lg font-black text-white">
        <Star className="h-5 w-5 text-sovereign-gold" />
        تقييمات بانتظار الاعتماد
        <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
          {pendingReviews.length}
        </span>
      </h2>
      <p className="text-[11px] font-bold leading-relaxed text-white/40">
        تقييمات مستأجرين حقيقيين بعد إيجار مكتمل — اعتمدها لتظهر على صفحة المنتج
        ويُعاد حساب المتوسط، أو ارفضها إن كانت مخالفة.
      </p>

      {reviewsFlash && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <p className="text-xs font-bold text-emerald-300">{reviewsFlash}</p>
        </div>
      )}

      {reviewsLoading ? (
        <div className="flex items-center justify-center gap-3 rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-8">
          <RefreshCw className="h-5 w-5 animate-spin text-sovereign-gold" />
          <span className="text-xs font-bold text-white/50">جارٍ تحميل الطابور…</span>
        </div>
      ) : pendingReviews.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[24px] border border-white/10 bg-white/[0.02] p-8 text-center">
          <CheckCircle2 className="h-8 w-8 text-emerald-400/50" />
          <p className="text-sm font-bold text-white/60">لا توجد تقييمات بانتظار الاعتماد</p>
        </div>
      ) : (
        <ul className="max-h-96 space-y-3 overflow-y-auto ps-1">
          {pendingReviews.map((r) => (
            <li
              key={r.id}
              className="rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-black text-white/85">
                  {r.reviewerName ?? "مستأجر"}
                  <span className="text-white/35"> على «{r.productName}»</span>
                </p>
                <div className="flex items-center gap-0.5" aria-label={`تقييم ${r.rating} من 5`}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={
                        s <= r.rating
                          ? "h-3.5 w-3.5 fill-sovereign-gold text-sovereign-gold"
                          : "h-3.5 w-3.5 text-white/20"
                      }
                    />
                  ))}
                </div>
              </div>
              {r.comment && (
                <p className="mt-2 text-[11px] font-bold leading-relaxed text-white/60">
                  {r.comment}
                </p>
              )}
              <p className="mt-1 text-[9px] font-bold text-white/30">
                {new Date(r.createdAt).toLocaleString("ar-DZ")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => void moderateReview(r.id, "approve")}
                  disabled={reviewBusyId === r.id}
                  className="flex min-h-11 items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-5 text-[11px] font-black text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  {reviewBusyId === r.id ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  اعتماد ونشر
                </button>
                <button
                  onClick={() => void moderateReview(r.id, "reject")}
                  disabled={reviewBusyId === r.id}
                  className="flex min-h-11 items-center gap-2 rounded-full border border-red-400/40 bg-red-500/10 px-5 text-[11px] font-black text-red-300 transition hover:bg-red-500/20 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  رفض
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── قيم نموذج المنتج — كائن وحيد مصدر الحقيقة بدل 9 مستويات pf* منفصلة ── */
interface ProductFormValues {
  nameAr: string;
  name: string;
  description: string;
  price: string;
  deposit: string;
  category: string;
  listingType: string;
  location: string;
  image: string;
}

const EMPTY_PRODUCT_FORM: ProductFormValues = {
  nameAr: "",
  name: "",
  description: "",
  price: "",
  deposit: "",
  category: "",
  listingType: "rental",
  location: "",
  image: "",
};

/* ══ حوار إضافة/تعديل المنتج — مُستخرج ══════
 * يملك: قيم النموذج (كائن productForm واحد)، تهيئة/جلب التفاصيل عند التعديل،
 * التصنيفات، التحقق، والحفظ (POST إنشاء / PATCH تحديث). الأب يحمل حالة الفتح فقط.
 * فشل تهيئة التعديل يبقى داخل الحوار (لا يُغلقه) ليبقى الخطأ مرئياً للمستخدم.
 * ══════════════════════════════════════════════════════════ */
function ProductFormDialog({
  open,
  editingProductId,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  editingProductId: string | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (nameAr: string, isEdit: boolean) => void;
}) {
  const [form, setForm] = useState<ProductFormValues>(EMPTY_PRODUCT_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(editingProductId !== null);
  const [submitting, setSubmitting] = useState(false);
  const [categories, setCategories] = useState<CatalogCategoryOption[]>([]);
  const categoriesRequested = useRef(false);

  const update = (patch: Partial<ProductFormValues>) =>
    setForm((f) => ({ ...f, ...patch }));

  const loadCategories = useCallback(() => {
    fetch("/api/catalog")
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error ?? "خطأ");
        setCategories(payload?.categories ?? []);
      })
      .catch(() => {
        // فشل صامت — تُعاد المحاولة عند فتح الحوار مجدداً
      });
  }, []);

  // تهيئة عند التركيب: إضافة → فارغ (التركيب الشرطي يضمن بداية نظيفة)؛
  // تعديل → جلب تفاصيل المنتج من /api/products/admin/[id] (بلا setState متزامن —
  // المؤشر يبدأ true من useState وتنتهي في finally).
  useEffect(() => {
    if (!open) return;
    if (!categoriesRequested.current) {
      categoriesRequested.current = true;
      loadCategories();
    }
    if (!editingProductId) return;
    let cancelled = false;
    fetch(`/api/products/admin/${editingProductId}`)
      .then(async (res) => {
        const payload = (await res.json().catch(() => null)) as
          | (AdminProductDetail & { error?: string })
          | null;
        if (!res.ok || !payload) {
          throw new Error(payload?.error ?? "تعذّر تحميل بيانات المنتج");
        }
        return payload;
      })
      .then((p) => {
        if (cancelled) return;
        setForm({
          nameAr: p.nameAr ?? "",
          name: p.name ?? "",
          description: p.description ?? "",
          price: String(p.pricePerDay ?? ""),
          deposit: String(p.depositAmount ?? ""),
          category: p.categoryId ?? "",
          listingType: p.listingType === "sale" ? "sale" : "rental",
          location: p.locationName ?? "",
          image: p.primaryImage ?? "",
        });
      })
      .catch(() => {
        // يبقى داخل الحوار — لا إغلاق ولا رسالة خارجية (سلوك أبسط وخطأ مرئي)
        if (!cancelled) setFormError("تعذّر تحميل بيانات المنتج — تحقّق من الشبكة");
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, editingProductId, loadCategories]);

  // حفظ النموذج: إنشاء عبر POST أو تحديث عبر PATCH
  const handleSubmit = async () => {
    setFormError(null);
    const price = Number(form.price);
    if (!form.nameAr.trim()) {
      setFormError("اسم المنتج بالعربية مطلوب");
      return;
    }
    if (!Number.isInteger(price) || price <= 0) {
      setFormError("أدخل سعراً يومياً صحيحاً بالدينار (أكبر من صفر)");
      return;
    }
    let deposit: number | null = null;
    if (form.deposit.trim() !== "") {
      deposit = Number(form.deposit);
      if (!Number.isInteger(deposit) || deposit < 0) {
        setFormError("الوديعة يجب أن تكون عدداً صحيحاً غير سالب");
        return;
      }
    }
    if (!form.category) {
      setFormError("اختر تصنيفاً للمنتج");
      return;
    }
    setSubmitting(true);
    try {
      const body = {
        nameAr: form.nameAr.trim(),
        name: form.name.trim(),
        description: form.description.trim(),
        pricePerDay: price,
        depositAmount: deposit ?? undefined,
        categoryId: form.category,
        listingType: form.listingType,
        locationName: form.location.trim(),
        primaryImage: form.image.trim() || null,
      };
      const res = editingProductId
        ? await fetch(`/api/products/admin/${editingProductId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          })
        : await fetch("/api/products/admin", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(payload?.error ?? "تعذّر حفظ المنتج");
        return;
      }
      const savedName = payload?.nameAr ?? form.nameAr.trim();
      setForm(EMPTY_PRODUCT_FORM);
      onSaved(savedName, Boolean(editingProductId));
    } catch {
      setFormError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setFormError(null);
        onOpenChange(o);
      }}
    >
      <DialogContent
        dir="rtl"
        className="max-h-[90vh] max-w-lg overflow-y-auto rounded-[32px] border-sovereign-gold/20 bg-sovereign-obsidian/95 p-6 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl sm:p-8"
      >
        <DialogHeader dir="rtl">
          <DialogTitle className="text-right text-lg font-black text-white">
            {editingProductId ? "تعديل المنتج" : "إضافة منتج جديد"}
          </DialogTitle>
          <DialogDescription className="text-right text-xs font-bold text-white/40">
            الحقول المعلّمة بنجمة مطلوبة — الأسعار بالدينار الجزائري الكامل.
          </DialogDescription>
        </DialogHeader>

        {formError && (
          <p className="flex items-center gap-2 rounded-2xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-xs font-bold text-red-300">
            <AlertCircle className="h-4 w-4" />
            {formError}
          </p>
        )}

        {detailLoading ? (
          <Skeleton className="h-72 w-full rounded-[24px]" />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pf-name-ar" className="text-[11px] font-black text-white/60">
                الاسم بالعربية *
              </Label>
              <Input
                id="pf-name-ar"
                value={form.nameAr}
                onChange={(e) => update({ nameAr: e.target.value })}
                aria-label="اسم المنتج بالعربية"
                placeholder="مثال: خيمة قماشية أربع مقاعد"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-name" className="text-[11px] font-black text-white/60">
                الاسم اللاتيني (اختياري)
              </Label>
              <Input
                id="pf-name"
                dir="ltr"
                value={form.name}
                onChange={(e) => update({ name: e.target.value })}
                aria-label="اسم المنتج اللاتيني"
                placeholder="Canvas Tent 4P"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-price" className="text-[11px] font-black text-white/60">
                السعر اليومي (دج) *
              </Label>
              <Input
                id="pf-price"
                type="number"
                dir="ltr"
                inputMode="numeric"
                min={1}
                value={form.price}
                onChange={(e) => update({ price: e.target.value })}
                aria-label="السعر اليومي بالدينار"
                placeholder="2500"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-deposit" className="text-[11px] font-black text-white/60">
                الوديعة (دج)
              </Label>
              <Input
                id="pf-deposit"
                type="number"
                dir="ltr"
                inputMode="numeric"
                min={0}
                value={form.deposit}
                onChange={(e) => update({ deposit: e.target.value })}
                aria-label="مبلغ الوديعة بالدينار"
                placeholder="5000"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-black text-white/60">التصنيف *</Label>
              <Select value={form.category} onValueChange={(v) => update({ category: v })} dir="rtl">
                <SelectTrigger className="h-11 w-full rounded-xl border-white/10 bg-white/5 text-right text-xs text-white">
                  <SelectValue placeholder="اختر التصنيف" />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nameAr}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-black text-white/60">نوع الإدراج</Label>
              <Select value={form.listingType} onValueChange={(v) => update({ listingType: v })} dir="rtl">
                <SelectTrigger className="h-11 w-full rounded-xl border-white/10 bg-white/5 text-right text-xs text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="rental">للإيجار</SelectItem>
                  <SelectItem value="sale">للبيع</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-location" className="text-[11px] font-black text-white/60">
                الموقع (اختياري)
              </Label>
              <Input
                id="pf-location"
                value={form.location}
                onChange={(e) => update({ location: e.target.value })}
                aria-label="موقع المنتج"
                placeholder="الجزائر العاصمة"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-image" className="text-[11px] font-black text-white/60">
                رابط الصورة الرئيسية (اختياري)
              </Label>
              <Input
                id="pf-image"
                dir="ltr"
                value={form.image}
                onChange={(e) => update({ image: e.target.value })}
                aria-label="رابط صورة المنتج"
                placeholder="https://..."
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="pf-description" className="text-[11px] font-black text-white/60">
                الوصف (اختياري)
              </Label>
              <Textarea
                id="pf-description"
                value={form.description}
                onChange={(e) => update({ description: e.target.value })}
                aria-label="وصف المنتج"
                placeholder="وصف مختصر للمنتج وحالته وشروط الإيجار..."
                className="min-h-24 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <SovereignButton
            variant="secondary"
            size="sm"
            disabled={submitting || detailLoading}
            onClick={() => onOpenChange(false)}
          >
            إلغاء
          </SovereignButton>
          <SovereignButton
            variant="primary"
            size="sm"
            isLoading={submitting}
            disabled={detailLoading}
            onClick={() => void handleSubmit()}
          >
            <Package className="h-4 w-4" />
            {editingProductId ? "حفظ التعديلات" : "إضافة المنتج"}
          </SovereignButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
