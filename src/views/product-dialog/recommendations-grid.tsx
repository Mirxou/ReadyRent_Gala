"use client";

// ═══════════════════════════════════════════════════════════════
// شبكة التوصيات الذكية — مستخرجة من product-dialog (نمط views/<name>/
// الفرعي المعتمد: contracts/disputes/vendor/admin نموذجاً).
// عرض فقط — بلا onSelect: الحوار الأم يبقى مكتفياً بذاته.
// ═══════════════════════════════════════════════════════════════

import { Sparkles, Star } from "lucide-react";
import { formatDZD } from "@/lib/payments/dzd";

export interface RecommendationItem {
  id: string;
  nameAr: string;
  pricePerDay: number;
  primaryImage: string | null;
  rating: number;
}

export function RecommendationsGrid({
  recommendations,
}: {
  recommendations: RecommendationItem[] | undefined;
}) {
  if (!recommendations || recommendations.length === 0) return null;
  return (
    <section className="mt-5 border-t border-white/5 pt-4">
      <h3 className="mb-2 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
        <Sparkles className="h-3.5 w-3.5 text-sovereign-gold" />
        توصيات ذكية
      </h3>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
        {recommendations.map((r) => (
          <div
            key={r.id}
            className="w-36 shrink-0 rounded-2xl border border-white/10 bg-white/5 p-2"
          >
            <div className="flex h-20 items-center justify-center overflow-hidden rounded-xl bg-white/5">
              {r.primaryImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={r.primaryImage}
                  alt={r.nameAr}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Sparkles className="h-5 w-5 text-white/20" />
              )}
            </div>
            <p className="mt-1.5 truncate text-[11px] font-bold text-white/80" title={r.nameAr}>
              {r.nameAr}
            </p>
            <p className="mt-0.5 text-[10px] font-black text-sovereign-gold">
              {formatDZD(r.pricePerDay)}/اليوم
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-[10px] font-bold text-white/50">
              <Star className="h-3 w-3 fill-sovereign-gold text-sovereign-gold" />
              {r.rating.toFixed(1)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
