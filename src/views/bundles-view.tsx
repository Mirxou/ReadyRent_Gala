"use client";

import React, { useEffect, useState } from "react";
import { Package, BadgePercent, Star, RefreshCw, AlertCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import type { Bundle } from "./types";
import { formatDZD } from "./types";

/** عرض الباقات المجمّعة (عروض القيمة السيادية). */
export function BundlesView({ onRequireLogin }: { onRequireLogin: () => void }) {
  const [bundles, setBundles] = useState<Bundle[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    fetch("/api/bundles")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setBundles(json.bundles ?? []);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل الباقات — حاول مجدداً"))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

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
          {bundles.map((b) => (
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

                <div className="mt-auto flex items-center justify-between border-t border-white/5 pt-4">
                  <div className="text-right">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/35">
                      الإجمالي
                    </p>
                    <p className="text-lg font-black text-sovereign-gold">
                      {formatDZD(b.totalPrice)}
                    </p>
                    <p className="text-[10px] font-bold text-white/35">
                      صالحة {b.validDays} {b.validDays === 1 ? "يوم" : "أيام"}
                    </p>
                  </div>
                  <SovereignButton variant="primary" size="sm" onClick={onRequireLogin}>
                    <Star className="h-4 w-4" />
                    احجز الباقة
                  </SovereignButton>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
