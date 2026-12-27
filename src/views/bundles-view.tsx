"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Package,
  BadgePercent,
  Star,
  RefreshCw,
  AlertCircle,
  Calculator,
  CalendarDays,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import type { Bundle } from "./types";
import { apiGet, apiSend } from "@/lib/api-client";
import { formatDZD } from "@/lib/dzd";

/** نموذج حجز الباقة لكل بطاقة: الأيام + تاريخ البداية + السعر المحسوب. */
interface BundleFormState {
  days: string;
  startDate: string;
  price: {
    days: number;
    subtotal: number;
    discount: number;
    total: number;
  } | null;
  mode: "calc" | "book" | null;
  flash: string | null;
  error: string | null;
}

/** تاريخ الغد بصيغة YYYY-MM-DD (بداية افتراضية معقولة للحجز). */
const tomorrowISO = () =>
  new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** عرض الباقات المجمّعة (عروض القيمة السيادية) + حجز فوري من المحفظة.
 * حجز الباقة يخصم المحفظة — إغلاق S2: الرصيد الجديد من استجابة الخادم
 * يُمرَّر للصدفة فتتحدّث شارة الترويسة فوراً بلا زيارة تبويب المحفظة. */
export function BundlesView({
  refreshKey,
  onRequireLogin,
  onWalletChange,
}: {
  refreshKey: number;
  onRequireLogin: () => void;
  onWalletChange?: (balance: number) => void;
}) {
  const [bundles, setBundles] = useState<Bundle[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forms, setForms] = useState<Record<string, BundleFormState>>({});
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    apiGet<{ bundles?: Bundle[] }>("/api/bundles", { signal: ac.signal })
      .then((r) => {
        if (ac.signal.aborted) return;
        if (r.ok) {
          setBundles(r.data?.bundles ?? []);
          setError(null);
        } else {
          setError("تعذّر تحميل الباقات — حاول مجدداً");
        }
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load, refreshKey]);

  const formOf = (b: Bundle): BundleFormState =>
    forms[b.id] ?? {
      days: String(Math.max(1, b.validDays || 1)),
      startDate: tomorrowISO(),
      price: null,
      mode: null,
      flash: null,
      error: null,
    };

  const patchForm = (b: Bundle, patch: Partial<BundleFormState>) => {
    setForms((prev) => {
      const base: BundleFormState = prev[b.id] ?? {
        days: String(Math.max(1, b.validDays || 1)),
        startDate: tomorrowISO(),
        price: null,
        mode: null,
        flash: null,
        error: null,
      };
      return { ...prev, [b.id]: { ...base, ...patch } };
    });
  };

  // ── حساب سعر الباقة لعدد الأيام ──
  const calcPrice = async (b: Bundle) => {
    const form = formOf(b);
    const days = Number(form.days);
    if (!Number.isInteger(days) || days < 1) {
      patchForm(b, { error: "أدخل عدداً صحيحاً من الأيام (1 على الأقل)" });
      return;
    }
    patchForm(b, { mode: "calc", error: null, flash: null });
    try {
      const r = await apiSend<{ days: number; subtotal: number; discount: number; total: number }>(
        `/api/bundles/${b.id}/calculate-price`,
        "POST",
        { days }
      );
      if (!r.ok) {
        patchForm(b, {
          error:
            r.error === "تعذّر الاتصال بالخادم"
              ? "تعذّر الاتصال بالخادم — تحقّق من الشبكة"
              : r.error || "تعذّر حساب السعر — حاول مجدداً",
        });
        return;
      }
      if (!r.data) {
        patchForm(b, { error: "استجابة غير متوقعة من الخادم — حاول مجدداً" });
        return;
      }
      patchForm(b, {
        price: {
          days: r.data.days,
          subtotal: r.data.subtotal,
          discount: r.data.discount,
          total: r.data.total,
        },
        flash: null,
        error: null,
      });
    } catch {
      patchForm(b, { error: "تعذّر الاتصال بالخادم — تحقّق من الشبكة" });
    } finally {
      patchForm(b, { mode: null });
    }
  };

  // ── حجز الباقة بالسداد من المحفظة ──
  const bookBundle = async (b: Bundle) => {
    const form = formOf(b);
    const days = Number(form.days);
    if (!Number.isInteger(days) || days < 1) {
      patchForm(b, { error: "أدخل عدداً صحيحاً من الأيام (1 على الأقل)" });
      return;
    }
    if (!form.startDate) {
      patchForm(b, { error: "حدّد تاريخ بداية الحجز" });
      return;
    }
    patchForm(b, { mode: "book", error: null, flash: null });
    try {
      const r = await apiSend<{
        days: number;
        subtotal: number;
        discount: number;
        total: number;
        walletBalance?: number;
      }>(`/api/bundles/${b.id}/book`, "POST", { startDate: form.startDate, days });
      if (!r.ok && r.status === 401) {
        onRequireLogin();
        patchForm(b, { error: "سجّل الدخول لحجز الباقة من المحفظة" });
        return;
      }
      if (!r.ok && r.status === 402) {
        patchForm(b, {
          error: r.error || "رصيد غير كافٍ — عبّئ المحفظة ثم أعد المحاولة",
        });
        return;
      }
      if (!r.ok) {
        patchForm(b, {
          error:
            r.error === "تعذّر الاتصال بالخادم"
              ? "تعذّر الاتصال بالخادم — تحقّق من الشبكة"
              : r.error || "تعذّر حجز الباقة — حاول مجدداً",
        });
        return;
      }
      patchForm(b, {
        price: r.data?.total
          ? {
              days: r.data.days,
              subtotal: r.data.subtotal,
              discount: r.data.discount,
              total: r.data.total,
            }
          : formOf(b).price,
        flash: `تم حجز باقة "${b.nameAr}" بنجاح — ${formatDZD(r.data?.total ?? 0)} محتجزة في الضمان لمدة ${r.data?.days ?? 0} ${r.data?.days === 1 ? "يوم" : "أيام"}. الحجز مرئي في تبويب حجوزاتي.`,
        error: null,
      });
      // S2: الرصيد بعد الاحتجاز يصل للصدفة فوراً — شارة الترويسة حية
      if (typeof r.data?.walletBalance === "number") {
        onWalletChange?.(r.data.walletBalance);
      }
    } catch {
      patchForm(b, { error: "تعذّر الاتصال بالخادم — تحقّق من الشبكة" });
    } finally {
      patchForm(b, { mode: null });
    }
  };

  return (
    <section aria-label="الباقات المجمّعة" className="w-full max-w-5xl space-y-5">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Package className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">الباقات السيادية</h2>
            <p className="text-[11px] font-bold text-white/40">
              عروض قيمة مجمّعة بخصومات موثّقة من المنصة
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث الباقات">
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {loading && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-72 rounded-[32px] bg-white/5" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {!loading && !error && bundles && bundles.length === 0 && (
        <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center text-xs font-bold text-white/40">
          لا توجد باقات معروضة حالياً
        </p>
      )}

      {!loading && !error && bundles && bundles.length > 0 && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {bundles.map((b) => {
            const form = formOf(b);
            return (
              <article
                key={b.id}
                className="group flex flex-col overflow-hidden rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 backdrop-blur-xl transition hover:border-sovereign-gold/40"
              >
                {b.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={b.image}
                    alt={b.nameAr}
                    className="h-40 w-full object-cover opacity-90 transition group-hover:opacity-100"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-40 w-full items-center justify-center bg-sovereign-gold/5">
                    <Package className="h-10 w-10 text-sovereign-gold/30" />
                  </div>
                )}

                <div className="flex flex-1 flex-col gap-4 p-6">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-base font-black leading-snug text-white">
                      {b.nameAr}
                    </h3>
                    {b.discountPercentage > 0 && (
                      <span className="flex shrink-0 items-center gap-1 rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10 px-3 py-1 text-[11px] font-black text-sovereign-gold">
                        <BadgePercent className="h-3.5 w-3.5" />
                        خصم {b.discountPercentage}%
                      </span>
                    )}
                  </div>

                  {b.descriptionAr && (
                    <p className="text-xs leading-relaxed text-white/50">
                      {b.descriptionAr}
                    </p>
                  )}

                  <ul className="flex flex-wrap gap-2">
                    {b.items.map((it) => (
                      <li
                        key={it.id}
                        className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[10px] font-bold text-white/60"
                      >
                        {it.nameAr}
                      </li>
                    ))}
                  </ul>

                  {/* حجز الباقة: الأيام + التاريخ + الحساب */}
                  <div className="space-y-3 rounded-[24px] border border-white/10 bg-white/[0.03] p-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor={`days-${b.id}`} className="text-[10px] font-black text-white/60">
                          عدد الأيام
                        </Label>
                        <Input
                          id={`days-${b.id}`}
                          type="number"
                          dir="ltr"
                          inputMode="numeric"
                          min={1}
                          max={365}
                          value={form.days}
                          onChange={(e) => patchForm(b, { days: e.target.value })}
                          aria-label="عدد أيام حجز الباقة"
                          className="h-10 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`start-${b.id}`} className="text-[10px] font-black text-white/60">
                          تاريخ البداية
                        </Label>
                        <Input
                          id={`start-${b.id}`}
                          type="date"
                          dir="ltr"
                          value={form.startDate}
                          onChange={(e) => patchForm(b, { startDate: e.target.value })}
                          aria-label="تاريخ بداية حجز الباقة"
                          className="h-10 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
                        />
                      </div>
                    </div>

                    {form.price && (
                      <div className="rounded-2xl border border-sovereign-gold/25 bg-sovereign-gold/5 p-3 text-center">
                        <p className="text-[10px] font-bold text-white/40">
                          الإجمالي لمدة {form.price.days} {form.price.days === 1 ? "يوم" : "أيام"}
                          {form.price.discount > 0 && ` — وفرت ${formatDZD(form.price.discount)}`}
                        </p>
                        <p className="text-lg font-black text-sovereign-gold">
                          {formatDZD(form.price.total)}
                        </p>
                      </div>
                    )}

                    {form.flash && (
                      <p className="flex items-start justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] font-bold leading-relaxed text-emerald-300">
                        <span className="flex items-start gap-1.5">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          {form.flash}
                        </span>
                        <button
                          onClick={() => patchForm(b, { flash: null })}
                          aria-label="إغلاق الرسالة"
                          className="shrink-0 text-emerald-300/60 hover:text-emerald-200"
                        >
                          <XCircle className="h-4 w-4" />
                        </button>
                      </p>
                    )}

                    {form.error && (
                      <p className="flex items-start justify-between gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-[11px] font-bold leading-relaxed text-red-300">
                        <span className="flex items-start gap-1.5">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          {form.error}
                        </span>
                        <button
                          onClick={() => patchForm(b, { error: null })}
                          aria-label="إغلاق رسالة الخطأ"
                          className="shrink-0 text-red-300/60 hover:text-red-200"
                        >
                          <XCircle className="h-4 w-4" />
                        </button>
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <SovereignButton
                        variant="secondary"
                        size="sm"
                        disabled={form.mode !== null}
                        isLoading={form.mode === "calc"}
                        onClick={() => void calcPrice(b)}
                      >
                        <Calculator className="h-4 w-4" />
                        احسب السعر
                      </SovereignButton>
                      <SovereignButton
                        variant="primary"
                        size="sm"
                        disabled={form.mode !== null}
                        isLoading={form.mode === "book"}
                        onClick={() => void bookBundle(b)}
                      >
                        <CalendarDays className="h-4 w-4" />
                        احجز الباقة
                      </SovereignButton>
                    </div>
                  </div>

                  <div className="mt-auto flex items-center justify-between border-t border-white/5 pt-4">
                    <div className="text-right">
                      <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/35">
                        الإجمالي المرجعي
                      </p>
                      <p className="text-lg font-black text-sovereign-gold">
                        {formatDZD(b.totalPrice)}
                      </p>
                      <p className="text-[10px] font-bold text-white/35">
                        صالحة {b.validDays} {b.validDays === 1 ? "يوم" : "أيام"}
                      </p>
                    </div>
                    <Star className="h-4 w-4 text-sovereign-gold/30" aria-hidden />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
