"use client";

import React, { useEffect, useState } from "react";
import {
  Store,
  BadgeCheck,
  MapPin,
  Star,
  RefreshCw,
  AlertCircle,
  Package,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { IdentityShield } from "@/shared/components/sovereign/identity-shield";
import type { VendorItem } from "./types";

/** البائعون السياديون — سوق موثّق بدرجات ثقة. */
export function VendorsView() {
  const [vendors, setVendors] = useState<VendorItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/vendors")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setVendors(json.vendors ?? []);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل البائعين — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, []);

  const load = () => {
    fetch("/api/vendors")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setVendors(json.vendors ?? []);
      })
      .catch(() => setError("تعذّر تحميل البائعين — حاول مجدداً"));
  };

  return (
    <section aria-label="البائعون" className="w-full max-w-5xl space-y-5">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Store className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">البائعون السياديون</h2>
            <p className="text-[11px] font-bold text-white/40">
              متاجر موثّقة بدرجات ثقة وسمعة مراجعات
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث البائعين">
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-40 rounded-[28px] bg-white/5" />
          ))}
        </div>
      )}

      {!loading && vendors && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {vendors.map((v) => (
            <article
              key={v.id}
              className="flex flex-col gap-4 rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-6 backdrop-blur-xl transition hover:border-sovereign-gold/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  {v.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={v.logo}
                      alt={v.nameAr}
                      className="h-12 w-12 rounded-2xl border border-white/10 object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-sovereign-gold/25 bg-sovereign-gold/10">
                      <Store className="h-5 w-5 text-sovereign-gold" />
                    </div>
                  )}
                  <div className="space-y-1">
                    <h3 className="flex items-center gap-1.5 text-sm font-black text-white">
                      {v.nameAr}
                      {v.isVerified && <BadgeCheck className="h-4 w-4 text-sovereign-gold" />}
                    </h3>
                    {(v.city || v.location) && (
                      <p className="flex items-center gap-1 text-[11px] font-bold text-white/40">
                        <MapPin className="h-3 w-3" />
                        {v.city ?? v.location}
                      </p>
                    )}
                  </div>
                </div>
                <IdentityShield
                  status={v.isVerified ? "verified" : "unverified"}
                  trustScore={v.trustScore}
                  showLabel={false}
                />
              </div>

              {v.descriptionAr && (
                <p className="text-xs leading-relaxed text-white/50">{v.descriptionAr}</p>
              )}

              <div className="mt-auto flex items-center justify-between border-t border-white/5 pt-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-bold text-white/40">
                  <span className="flex items-center gap-1 text-sovereign-gold/80">
                    <Star className="h-3 w-3" />
                    {v.rating.toFixed(1)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Package className="h-3 w-3" />
                    {v.productsCount} منتج
                  </span>
                  <span>{v.totalSales} عملية</span>
                </div>
                <span className="rounded-full bg-white/5 px-3 py-1 text-[10px] font-black text-white/50">
                  ثقة {v.trustScore}/100
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
