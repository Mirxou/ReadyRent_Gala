"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ShoppingCart,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  CalendarDays,
  RefreshCw,
  ArrowLeft,
  ShoppingBag,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { formatDZD } from "@/lib/payments/dzd";

interface CartItemView {
  id: string;
  productId: string;
  productName: string | null;
  productImage: string | null;
  pricePerDay: number;
  isProductAvailable: boolean;
  startDate: string | null;
  endDate: string | null;
  quantity: number;
  size: string | null;
  color: string | null;
  quote: { days: number; rent: number; deposit: number; charge: number };
}

interface CartSummary {
  count: number;
  totalRent: number;
  totalDeposit: number;
  totalCharge: number;
}

interface CheckoutResult {
  created: Array<{
    id: string;
    productName: string | null;
    totalPrice: number;
    days: number;
  }>;
  failures: Array<{ productName: string | null; error: string }>;
  remaining: number;
}

/** عرض السلة — نقل رحلة السلة من التطبيق القديم إلى التطبيق النهائي. */
export function CartView({
  refreshKey,
  onGoBookings,
  onCartCountChange,
}: {
  refreshKey: number;
  onGoBookings: () => void;
  onCartCountChange: (count: number) => void;
}) {
  const [items, setItems] = useState<CartItemView[] | null>(null);
  const [summary, setSummary] = useState<CartSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckoutResult | null>(null);

  const load = useCallback(() => {
    fetch("/api/bookings/cart")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setItems(json.cart ?? []);
        setSummary(json.summary ?? null);
        onCartCountChange(json.summary?.count ?? 0);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل السلة — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, [onCartCountChange]);

  useEffect(() => {
    // إعادة الجلب عند تغيّر مفتاح التحديث — دون إعادة تعيين حالة متزامنة
    load();
  }, [load, refreshKey]);

  const removeItem = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/cart/items/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "تعذّر حذف العنصر");
        return;
      }
      load();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  };

  const clearCart = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/bookings/cart", { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "تعذّر تفريغ السلة");
        return;
      }
      setResult(null);
      load();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  };

  const saveDates = async (
    item: CartItemView,
    field: "startDate" | "endDate",
    value: string
  ) => {
    if (!value) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/cart/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "تعذّر تحديث التواريخ");
        return;
      }
      load();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  };

  const checkout = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings/cart", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر إخراج السلة");
        return;
      }
      setResult(data as CheckoutResult);
      load();
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="سلة الحجوزات" className="w-full max-w-5xl space-y-5">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <ShoppingCart className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">سلة الحجوزات</h2>
            <p className="text-[11px] font-bold text-white/40">
              اجمع منتجاتك المتعددة في طلب واحد — إخراج يُنشئ حجزاً لكل عنصر
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث السلة">
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {loading && (
        <div className="space-y-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-40 rounded-[32px] bg-white/5" />
          ))}
        </div>
      )}

      {!loading && error && !items && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {!loading && items && items.length === 0 && !result && (
        <div className="flex flex-col items-center gap-4 rounded-[32px] border border-white/10 bg-white/[0.03] p-12 text-center">
          <ShoppingBag className="h-12 w-12 text-sovereign-gold/30" />
          <div>
            <p className="text-sm font-black text-white/70">سلتك فارغة</p>
            <p className="mt-1 text-[11px] font-bold leading-relaxed text-white/40">
              من الكتالوج، افتح أي منتج واختر التواريخ ثم «أضف إلى السلة» —
              أو احجز مباشرة بمنتج واحد.
            </p>
          </div>
        </div>
      )}

      {!loading && error && items && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {result && (
        <div
          role="status"
          className="space-y-3 rounded-[32px] border border-emerald-500/30 bg-emerald-500/[0.07] p-6"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
            <p className="text-sm font-black text-emerald-300">
              أُنشئ {result.created.length} حجزاً {result.created.length === 1 ? "قيد الانتظار" : "قيد الانتظار"} — أكمل السداد من «حجوزاتي»
            </p>
          </div>
          <ul className="space-y-1.5">
            {result.created.map((b) => (
              <li
                key={b.id}
                className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs font-bold"
              >
                <span className="text-white/75">{b.productName ?? "منتج"}</span>
                <span className="text-sovereign-gold">
                  {b.days} يوم · {formatDZD(b.totalPrice)}
                </span>
              </li>
            ))}
          </ul>
          {result.failures.length > 0 && (
            <ul className="space-y-1.5">
              {result.failures.map((f, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-[11px] font-bold text-amber-300"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {f.productName ?? "عنصر"}: {f.error}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <SovereignButton variant="primary" size="md" onClick={onGoBookings}>
            <CalendarDays className="h-4 w-4" />
            الذهاب إلى حجوزاتي لإتمام السداد
          </SovereignButton>
        </div>
      )}

      {!loading && items && items.length > 0 && (
        <>
          <div className="space-y-4">
            {items.map((item) => (
              <article
                key={item.id}
                className="flex flex-col gap-4 rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 p-4 backdrop-blur-xl transition hover:border-sovereign-gold/40 sm:flex-row sm:items-center"
              >
                <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-[24px] bg-white/5 sm:h-24 sm:w-24">
                  {item.productImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.productImage}
                      alt={item.productName ?? "منتج"}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <ShoppingBag className="h-8 w-8 text-sovereign-gold/30" />
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-sm font-black leading-snug text-white">
                      {item.productName ?? "منتج"}
                      {!item.isProductAvailable && (
                        <span className="me-2 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[9px] font-black text-amber-300">
                          غير متاح — سيُرفض عند الإخراج
                        </span>
                      )}
                    </h3>
                    <button
                      type="button"
                      onClick={() => void removeItem(item.id)}
                      disabled={busy}
                      aria-label={`إزالة ${item.productName ?? "العنصر"} من السلة`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-red-500/20 text-red-300 transition hover:border-red-500/50 hover:bg-red-500/10"
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-white/50">
                    <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                      {formatDZD(item.pricePerDay)} / يوم
                    </span>
                    {item.quantity > 1 && (
                      <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                        الكمية {item.quantity}
                      </span>
                    )}
                    {item.size && (
                      <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                        مقاس {item.size}
                      </span>
                    )}
                    {item.color && (
                      <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                        {item.color}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <div className="space-y-1">
                      <span className="block text-[9px] font-black uppercase tracking-[0.15em] text-white/40">
                        من
                      </span>
                      <Input
                        type="date"
                        dir="ltr"
                        value={item.startDate ?? ""}
                        onChange={(e) =>
                          void saveDates(item, "startDate", e.target.value)
                        }
                        aria-label="تاريخ البداية"
                        className="h-10 w-36 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="block text-[9px] font-black uppercase tracking-[0.15em] text-white/40">
                        إلى
                      </span>
                      <Input
                        type="date"
                        dir="ltr"
                        value={item.endDate ?? ""}
                        onChange={(e) =>
                          void saveDates(item, "endDate", e.target.value)
                        }
                        aria-label="تاريخ النهاية"
                        className="h-10 w-36 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
                      />
                    </div>
                    <div className="me-auto rounded-2xl border border-sovereign-gold/15 bg-sovereign-gold/[0.04] px-4 py-2 text-left">
                      {item.quote.days > 0 ? (
                        <>
                          <p className="text-[9px] font-black uppercase tracking-[0.2em] text-white/35">
                            {item.quote.days} {item.quote.days === 1 ? "يوم" : "أيام"}
                          </p>
                          <p className="text-sm font-black text-sovereign-gold">
                            {formatDZD(item.quote.charge)}
                          </p>
                          <p className="text-[9px] font-bold text-white/35">
                            كراء {formatDZD(item.quote.rent)} + وديعة{" "}
                            {formatDZD(item.quote.deposit)}
                          </p>
                        </>
                      ) : (
                        <p className="text-[10px] font-bold text-white/40">
                          اختر التواريخ لعرض السعر
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="flex flex-col gap-4 rounded-[32px] border border-sovereign-gold/15 bg-sovereign-gold/[0.04] p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 text-right">
              <div className="flex items-center gap-3 text-xs font-bold text-white/60">
                <span>الإجمالي الفرعي للكراء</span>
                <span className="text-white">{formatDZD(summary?.totalRent ?? 0)}</span>
              </div>
              <div className="flex items-center gap-3 text-xs font-bold text-white/60">
                <span>مجموع الودائع (تُسترد)</span>
                <span className="text-white">{formatDZD(summary?.totalDeposit ?? 0)}</span>
              </div>
              <div className="flex items-center gap-3 border-t border-white/5 pt-1.5 text-sm font-black">
                <span className="text-white/80">الإجمالي المحتجز عند السداد</span>
                <span className="text-sovereign-gold">
                  {formatDZD(summary?.totalCharge ?? 0)}
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <SovereignButton
                variant="primary"
                size="md"
                disabled={busy}
                onClick={() => void checkout()}
                aria-label="إخراج السلة وإنشاء الحجوزات"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowLeft className="h-4 w-4" />
                )}
                إخراج السلة — إنشاء {items.length} {items.length === 1 ? "حجز" : "حجوزات"}
              </SovereignButton>
              <SovereignButton
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void clearCart()}
              >
                <Trash2 className="h-3.5 w-3.5" />
                تفريغ السلة
              </SovereignButton>
            </div>
          </div>

          <p className="text-center text-[10px] leading-relaxed text-white/35">
            الإخراج يُنشئ حجزاً منفصلاً لكل عنصر (بالتحقق الكامل: التعارض والتوفر وحد
            الاشتراك) — السداد خطوة لاحقة لكل حجز من «حجوزاتي».
          </p>
        </>
      )}
    </section>
  );
}
