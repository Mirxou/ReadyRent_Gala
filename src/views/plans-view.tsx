"use client";

import React, { useEffect, useState } from "react";
import {
  Crown,
  ShieldCheck,
  Sparkles,
  Infinity as InfinityIcon,
  RefreshCw,
  AlertCircle,
  Check,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import type { InsurancePlanItem, MyPlanItem, SubscriptionPlanItem } from "./types";
import { formatDZD } from "./types";
import { cn } from "@/lib/utils";

interface PlansData {
  subscriptions: SubscriptionPlanItem[];
  insurance: InsurancePlanItem[];
  myPlans: MyPlanItem[];
}

/** الاشتراكات والتأمين السيادي. */
export function PlansView({
  session,
  onRequireLogin,
}: {
  session: { email: string } | null;
  onRequireLogin: () => void;
}) {
  const [data, setData] = useState<PlansData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/plans")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل الخطط — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, [session]);

  const load = () => {
    fetch("/api/plans")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
      })
      .catch(() => setError("تعذّر تحميل الخطط — حاول مجدداً"));
  };

  return (
    <section aria-label="الاشتراكات والتأمين" className="w-full max-w-4xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Crown className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">الاشتراكات والتأمين</h2>
            <p className="text-[11px] font-bold text-white/40">
              عضويات سيادية وتغطية حماية للقطع الثمينة
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث الخطط">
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
        <div className="space-y-5">
          <Skeleton className="h-40 rounded-[32px] bg-white/5" />
          <Skeleton className="h-32 rounded-[32px] bg-white/5" />
        </div>
      )}

      {/* اشتراكي الحالي */}
      {!loading && data && data.myPlans.length > 0 && (
        <GlassPanel variant="gold" className="flex items-center justify-between gap-4 rounded-[28px] p-5">
          <div className="flex items-center gap-3">
            <Sparkles className="h-5 w-5 text-sovereign-gold" />
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                اشتراكك النشط
              </p>
              <p className="text-sm font-black text-sovereign-gold">
                {data.myPlans[0].planNameAr}
              </p>
            </div>
          </div>
          {data.myPlans[0].endDate && (
            <p dir="ltr" className="text-[10px] font-mono text-white/40">
              حتى {new Date(data.myPlans[0].endDate).toLocaleDateString("ar-DZ")}
            </p>
          )}
        </GlassPanel>
      )}

      {/* خطط الاشتراك */}
      {!loading && data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
              <Crown className="h-4 w-4 text-sovereign-gold" />
              عضويات المنصة
            </h3>
            {!session && (
              <SovereignButton variant="secondary" size="sm" onClick={onRequireLogin}>
                سجّل دخولك للاشتراك
              </SovereignButton>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {data.subscriptions.map((p, i) => (
              <article
                key={p.id}
                className={cn(
                  "flex flex-col gap-3 rounded-[28px] border p-5",
                  i === 2
                    ? "border-sovereign-gold/40 bg-sovereign-gold/5"
                    : "border-white/10 bg-white/[0.03]"
                )}
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-black text-white">{p.nameAr}</h4>
                  {i === 2 && (
                    <span className="rounded-full bg-sovereign-gold/15 px-2 py-0.5 text-[9px] font-black text-sovereign-gold">
                      الأكثر اختياراً
                    </span>
                  )}
                </div>
                <p className="text-lg font-black text-sovereign-gold">
                  {p.price === 0 ? "مجاني" : formatDZD(p.price)}
                  {p.price > 0 && (
                    <span className="text-[10px] font-bold text-white/35"> /شهر</span>
                  )}
                </p>
                <p className="flex items-center gap-1.5 text-[11px] font-bold text-white/50">
                  {p.bookingsLimit === -1 ? (
                    <>
                      <InfinityIcon className="h-3.5 w-3.5 text-sovereign-gold" />
                      حجوزات غير محدودة
                    </>
                  ) : (
                    `${p.bookingsLimit} حجوزات شهرياً`
                  )}
                </p>
                <ul className="mt-auto space-y-1.5">
                  {p.features.slice(0, 4).map((f, fi) => (
                    <li key={fi} className="flex items-start gap-1.5 text-[10px] font-bold text-white/55">
                      <Check className="mt-0.5 h-3 w-3 shrink-0 text-sovereign-gold" />
                      {f}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* التأمين */}
      {!loading && data && data.insurance.length > 0 && (
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
            <ShieldCheck className="h-4 w-4 text-sovereign-gold" />
            خطط التأمين السيادي
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {data.insurance.map((p) => (
              <article
                key={p.id}
                className="flex flex-col gap-3 rounded-[28px] border border-white/10 bg-white/[0.03] p-5"
              >
                <h4 className="text-sm font-black text-white">{p.nameAr}</h4>
                <p className="text-base font-black text-sovereign-gold">
                  {formatDZD(p.price)}
                  <span className="text-[10px] font-bold text-white/35"> /بوليصة</span>
                </p>
                {p.coverageAr && (
                  <p className="mt-auto text-xs leading-relaxed text-white/50">
                    {p.coverageAr}
                  </p>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
