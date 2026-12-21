"use client";

import React, { useCallback, useEffect, useState } from "react";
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
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { cn } from "@/lib/utils";
import { apiGet, apiSend } from "@/lib/api-client";
import { formatDZD } from "@/lib/payments/dzd";
import { KybPanel } from "./vendor/kyb-panel";
import { VendorAccounting, type AccountingReport } from "./vendor/accounting-panel";
import { PayoutsPanel } from "./vendor/payouts-panel";
import { ReviewsModeration } from "./vendor/reviews-moderation";
import { ProductFormDialog } from "./vendor/product-form-dialog";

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

/** تفاصيل المنتج المملوءة من GET /api/products/admin/[id] */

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


/* ── وحدة المحاسبة (درس DoorLoop: عمق B2B محاسبي) — GET /api/vendors/accounting/report ── */

const statusStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  confirmed: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  active: "border-sovereign-gold/40 bg-sovereign-gold/10 text-sovereign-gold",
  completed: "border-white/20 bg-white/5 text-white/60",
  cancelled: "border-red-400/30 bg-red-400/10 text-red-300",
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
    apiGet<DashboardPayload>("/api/vendors/dashboard").then((r) => {
      if (r.ok) {
        setData(r.data);
        setError(null);
      } else {
        setError(r.error || "تعذّر تحميل لوحة البائع — حاول مجدداً");
      }
    }).finally(() => {
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  // ── تحميل تقرير المحاسبة — 403 لغير البائع/المدير ⇒ تخطٍّ صامت ──
  const loadAccounting = useCallback(() => {
    apiGet<AccountingReport>("/api/vendors/accounting/report").then((r) => {
      if (!r.ok) {
        // 401/403 لغير البائع/المدير ⇒ تخطٍّ صامت — وأي فشل آخر يُسقط التقرير كذلك
        setAccounting(null);
        return;
      }
      setAccounting(r.data);
    }).finally(() => {
      setAccountingLoading(false);
    });
  }, []);

  useEffect(() => {
    loadAccounting();
  }, [loadAccounting, refreshKey]);

  // إجراءات الكاشير مسارات فرعية بيانية — كلها تعبر محرك booking-core الموحّد
  // نفسه الذي تعبره رحلة الزبون (لا ازدواجية منطق):
  //   تأكيد/تفعيل → PATCH bookings/[id]/status، إتمام → POST release-escrow،
  //   إلغاء → POST cancel، إتاحة منتج → PATCH products/[id]/availability
  const runVendorAction = useCallback(
    async (
      path: string,
      method: "POST" | "PATCH",
      body: unknown,
      busy: (id: string | null) => void
    ) => {
      try {
        const res = await apiSend<unknown>(path, method, body);
        if (!res.ok) {
          setError(res.error || "تعذّر تنفيذ الإجراء");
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

  /** حالة الطلب → المسار الفرعي البيتي المناسب (نفس الأنوية). */
  const bookingStatusAction = useCallback(
    (bookingId: string, status: string): { path: string; method: "POST" | "PATCH"; body: unknown } =>
      status === "completed"
        ? { path: `/api/bookings/${bookingId}/release-escrow`, method: "POST", body: undefined }
        : status === "cancelled"
          ? { path: `/api/bookings/${bookingId}/cancel`, method: "POST", body: { reason: "" } }
          : { path: `/api/bookings/${bookingId}/status`, method: "PATCH", body: { status } },
    []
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
      const res = await apiSend<unknown>(`/api/products/admin/${id}`, "DELETE");
      if (!res.ok) {
        setProductError(res.error || "تعذّر حذف المنتج");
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
                          const act = bookingStatusAction(o.id, a.status);
                          void runVendorAction(act.path, act.method, act.body, setBusyOrderId);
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
                    void runVendorAction(
                      `/api/products/${p.id}/availability`,
                      "PATCH",
                      { isAvailable: !p.isAvailable },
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
