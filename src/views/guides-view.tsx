"use client";

import React, { useEffect, useState } from "react";
import {
  Compass,
  BadgeCheck,
  MapPin,
  Phone,
  Star,
  RefreshCw,
  AlertCircle,
  Clock,
  Hammer,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { IdentityShield } from "@/shared/components/sovereign/identity-shield";
import { cn } from "@/lib/utils";
import type { Artisan, GuideCategory, GuideService } from "./types";

interface GuidesData {
  categories: GuideCategory[];
  services: GuideService[];
  artisans: Artisan[];
}

/** الدليل المحلي: خدمات موثقة + حرفيون جزائريون. */
export function GuidesView() {
  const [data, setData] = useState<GuidesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCat, setActiveCat] = useState<string>("");

  const load = () => {
    const qs = activeCat ? `?category=${activeCat}` : "";
    fetch(`/api/guides${qs}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل الدليل المحلي — حاول مجدداً"))
      .finally(() => setLoading(false));
  };

  useEffect(load, [activeCat]);

  return (
    <section aria-label="الدليل المحلي" className="w-full max-w-5xl space-y-5">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Compass className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">الدليل المحلي</h2>
            <p className="text-[11px] font-bold text-white/40">
              خدمات وحرفيون جزائريون موثقون بدرجات ثقة
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث الدليل">
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {/* فئات الدليل */}
      {data && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActiveCat("")}
            className={cn(
              "rounded-full border px-4 py-2 text-[11px] font-black transition",
              activeCat === ""
                ? "border-sovereign-gold/50 bg-sovereign-gold/10 text-sovereign-gold"
                : "border-white/10 bg-white/[0.03] text-white/50 hover:text-white/80"
            )}
          >
            الكل
          </button>
          {data.categories.map((c) => (
            <button
              key={c.id}
              onClick={() => setActiveCat(c.slug)}
              className={cn(
                "rounded-full border px-4 py-2 text-[11px] font-black transition",
                activeCat === c.slug
                  ? "border-sovereign-gold/50 bg-sovereign-gold/10 text-sovereign-gold"
                  : "border-white/10 bg-white/[0.03] text-white/50 hover:text-white/80"
              )}
            >
              {c.nameAr}
              <span className="mr-1 text-white/30">({c.serviceCount})</span>
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44 rounded-[32px] bg-white/5" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {/* الخدمات المحلية */}
      {!loading && !error && data && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {data.services.map((s) => (
            <article
              key={s.id}
              className="flex flex-col gap-4 rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 p-6 backdrop-blur-xl transition hover:border-sovereign-gold/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <h3 className="flex items-center gap-2 text-sm font-black text-white">
                    {s.nameAr}
                    {s.isVerified && <BadgeCheck className="h-4 w-4 text-sovereign-gold" />}
                  </h3>
                  <p className="flex items-center gap-1 text-[11px] font-bold text-white/40">
                    {s.category?.nameAr && (
                      <span className="rounded-full bg-white/5 px-2 py-0.5">
                        {s.category.nameAr}
                      </span>
                    )}
                    {s.city && (
                      <>
                        <MapPin className="h-3 w-3" />
                        {s.city}
                      </>
                    )}
                  </p>
                </div>
                <span className="flex shrink-0 items-center gap-1 rounded-full border border-sovereign-gold/20 bg-sovereign-gold/5 px-2.5 py-1 text-[11px] font-black text-sovereign-gold">
                  <Star className="h-3 w-3" />
                  {s.rating.toFixed(1)}
                  <span className="text-white/30">({s.reviewCount})</span>
                </span>
              </div>

              {s.descriptionAr && (
                <p className="text-xs leading-relaxed text-white/50">{s.descriptionAr}</p>
              )}

              <div className="mt-auto flex items-center justify-between border-t border-white/5 pt-4">
                <div className="space-y-1">
                  {s.priceRange && (
                    <p className="text-[11px] font-black text-white/70">{s.priceRange}</p>
                  )}
                  {s.phone && (
                    <a
                      href={`tel:${s.phone}`}
                      dir="ltr"
                      className="flex items-center gap-1 text-[11px] font-bold text-sovereign-gold/80 hover:text-sovereign-gold"
                    >
                      <Phone className="h-3 w-3" />
                      {s.phone}
                    </a>
                  )}
                </div>
                {s.whatsapp && (
                  <a
                    href={`https://wa.me/${s.whatsapp.replace(/\D/g, "")}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 rounded-full border border-green-500/30 bg-green-500/10 px-3 py-1.5 text-[11px] font-black text-green-400 transition hover:bg-green-500/20"
                  >
                    واتساب
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* الحرفيون */}
      {!loading && !error && data && data.artisans.length > 0 && (
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
            <Hammer className="h-4 w-4 text-sovereign-gold" />
            حرفيو الأزياء الجزائرية
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.artisans.map((a) => (
              <article
                key={a.id}
                className="flex flex-col gap-3 rounded-[28px] border border-white/10 bg-white/[0.03] p-5 transition hover:border-sovereign-gold/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-black text-white">{a.nameAr}</h4>
                  <IdentityShield
                    status={a.isVerified ? "verified" : "unverified"}
                    trustScore={a.trustScore}
                    showLabel={false}
                  />
                </div>
                {a.specialtyAr && (
                  <p className="text-[11px] font-bold text-sovereign-gold/80">
                    {a.specialtyAr}
                  </p>
                )}
                {a.bioAr && (
                  <p className="text-xs leading-relaxed text-white/45">{a.bioAr}</p>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-bold text-white/40">
                  <span className="flex items-center gap-1 text-sovereign-gold/70">
                    <Star className="h-3 w-3" />
                    {a.rating.toFixed(1)}
                  </span>
                  <span>ثقة {a.trustScore}/100</span>
                  <span>{a.completedOrders} طلب مكتمل</span>
                  {a.responseTime && (
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {a.responseTime}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
