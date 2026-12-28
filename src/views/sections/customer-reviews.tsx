"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, CalendarDays, MessageCircle, Quote, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { apiGet } from "@/lib/api-client";

/**
 * CustomerReviewsStrip — شريط تقييمات المستأجرين
 * (تكييف customer-reviews القديم إلى شريط تمرير أفقي).
 *
 * لمسات القديم المنقولة:
 * - رأس القسم: أيقونة داخل رقاقة ذهبية + سطر علوي متباعد + عنوان
 *   بلمسة ذهبية + خط ذهبي مضيء (بديل CSS عن SovereignGlow).
 * - بطاقات زجاجية داكنة بحد ذهبي عند التحويم (موتيف GlassPanel obsidian
 *   بلا framer-motion) مع ارتفاع خفيف وتوهج ذهبي.
 * - دخول متدرّج خالص CSS بتأخير 0.12s لكل بطاقة.
 *
 * Phase K (صدق بصري): البيانات حيّة الآن — GET /api/reviews بلا
 * بارامترات يعيد آخر 8 تقييمات معتمدة بتعليق عبر المنصة كلها.
 * لا بيانات ثابتة بعد اليوم:
 *  • تحميل   → ثلاث بطاقات هيكلية زجاجية بلا نص.
 *  • فراغ    → بطاقة «لا توجد تقييمات معتمدة بعد» — حقيقة تُعرض لا تُخفى.
 *  • خطأ     → القسم يختفي كاملاً (لا بديل مُختلق ولا رسالة ضجيج).
 * شارة التحقق (BadgeCheck) تظهر فقط للتقييمات الموثّقة فعلاً —
 * ومكان المدينة الوهمية تاريخ التقييم الحقيقي بشهر/سنة عربيّين.
 */

/** تقييم حيّ كما يردّه GET /api/reviews (بلا productId — تغذية منصة-wide). */
interface LiveReview {
  id: string;
  reviewerName: string;
  rating: number;
  comment: string | null;
  isVerified: boolean;
  createdAt: string;
  productName: string;
}

type ReviewsLoad =
  | { phase: "loading" }
  | { phase: "ready"; reviews: LiveReview[] }
  | { phase: "empty" }
  // الخطأ يُخفي القسم كاملاً — لا تقييمات ملفقة ولا شريط فارغ مربك
  | { phase: "error" };

/** مُنسِّق شهر/سنة بالعربية — على مستوى الوحدة (Intl.format مكلف). */
const REVIEW_MONTH_FORMATTER = new Intl.DateTimeFormat("ar", {
  year: "numeric",
  month: "long",
});

/** شهر التقييم — سلسلة فارغة عند تاريخ غير صالح (لا نص مُختلق). */
function reviewMonth(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : REVIEW_MONTH_FORMATTER.format(d);
}

function Stars({ rating }: { rating: number }) {
  const filled = Math.round(rating);
  return (
    <div className="flex items-center gap-1" role="img" aria-label={`${rating} من 5`}>
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          className={cn(
            "h-4 w-4",
            i < filled ? "fill-sovereign-gold text-sovereign-gold" : "text-sovereign-gold/20"
          )}
        />
      ))}
    </div>
  );
}

/** هيكل تحميل — بطاقة زجاجية بنفس أبعاد البطاقة الحيّة، بلا نص. */
function ReviewSkeleton() {
  return (
    <div className="w-[280px] shrink-0 snap-start sm:w-[320px]">
      <div className="w-[280px] rounded-[2rem] border border-sovereign-gold/10 bg-sovereign-black/70 p-6 sm:w-[320px]">
        <div className="flex items-center justify-between">
          <div className="h-4 w-24 animate-pulse rounded-full bg-sovereign-gold/10" />
          <div className="h-6 w-6 animate-pulse rounded-full bg-sovereign-gold/10" />
        </div>
        <div className="mt-4 space-y-2">
          <div className="h-3 w-full animate-pulse rounded-full bg-sovereign-gold/10" />
          <div className="h-3 w-4/5 animate-pulse rounded-full bg-sovereign-gold/10" />
          <div className="h-3 w-3/5 animate-pulse rounded-full bg-sovereign-gold/10" />
        </div>
        <div className="mt-5 flex items-center gap-2.5 border-t border-sovereign-gold/10 pt-4">
          <div className="h-10 w-10 animate-pulse rounded-full bg-sovereign-gold/10" />
          <div className="h-3 w-28 animate-pulse rounded-full bg-sovereign-gold/10" />
        </div>
      </div>
    </div>
  );
}

export function CustomerReviewsStrip() {
  const [load, setLoad] = useState<ReviewsLoad>({ phase: "loading" });

  useEffect(() => {
    const ac = new AbortController();
    apiGet<{ reviews: LiveReview[] }>("/api/reviews", { signal: ac.signal }).then(
      (res) => {
        if (ac.signal.aborted) return;
        // التعليق الفارغ يُستبعد محلياً أيضاً — بطاقة بلا اقتباس تُكسر التصميم
        const reviews = res.ok
          ? (res.data?.reviews ?? []).filter((r) => (r.comment ?? "").trim())
          : null;
        if (reviews === null) setLoad({ phase: "error" });
        else if (reviews.length === 0) setLoad({ phase: "empty" });
        else setLoad({ phase: "ready", reviews });
      }
    );
    return () => ac.abort();
  }, []);

  if (load.phase === "error") return null;

  return (
    <section className="px-4 py-16 sm:px-6 md:py-24">
      <div className="mx-auto max-w-6xl">
        {/* ── رأس القسم — لمسة القديم ── */}
        <header className="animate-fade-up mb-10 text-center md:mb-14">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-sovereign-gold/10 text-sovereign-gold">
            <MessageCircle className="h-7 w-7" />
          </div>
          <p className="mb-3 text-[10px] font-black uppercase tracking-[0.4em] text-sovereign-gold/60">
            تقييمات المستأجرين
          </p>
          <h2 className="text-3xl font-black not-italic tracking-tighter sm:text-4xl md:text-5xl">
            ماذا يقول <span className="text-sovereign-gold">مستأجرونا</span>
          </h2>
          <div className="glow-gold mx-auto mt-4 h-1 w-24 rounded-full bg-sovereign-gold/60" />
        </header>

        {/* ── تحميل: هيكل بلا نص ── */}
        {load.phase === "loading" && (
          <div
            className="scrollbar-hide -mx-4 flex snap-x gap-5 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6"
            style={{
              maskImage:
                "linear-gradient(to left, transparent, black 32px, black calc(100% - 32px), transparent)",
              WebkitMaskImage:
                "linear-gradient(to left, transparent, black 32px, black calc(100% - 32px), transparent)",
            }}
          >
            <ReviewSkeleton />
            <ReviewSkeleton />
            <ReviewSkeleton />
          </div>
        )}

        {/* ── فراغ: حقيقة تُعرض — لا تقييمات معتمدة بعد ── */}
        {load.phase === "empty" && (
          <div className="animate-fade-up mx-auto max-w-xl rounded-[2rem] border border-sovereign-gold/15 bg-sovereign-black/70 p-8 text-center backdrop-blur-xl">
            <MessageCircle className="mx-auto h-8 w-8 text-sovereign-gold/40" aria-hidden="true" />
            <p className="mt-4 text-sm font-bold text-foreground/85">
              لا توجد تقييمات معتمدة بعد
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              التقييمات هنا تُبنى على كراء مكتمل فعلاً — أول تجربة معتمدة ستنشر
              تلقائياً هنا بعد مراجعة الإشراف.
            </p>
          </div>
        )}

        {/* ── شريط التمرير الأفقي بالتقييمات الحيّة ── */}
        {load.phase === "ready" && (
          <div
            className="scrollbar-hide -mx-4 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6"
            style={{
              maskImage:
                "linear-gradient(to left, transparent, black 32px, black calc(100% - 32px), transparent)",
              WebkitMaskImage:
                "linear-gradient(to left, transparent, black 32px, black calc(100% - 32px), transparent)",
            }}
          >
            {load.reviews.map((review, i) => {
              const month = reviewMonth(review.createdAt);
              return (
                <div
                  key={review.id}
                  className="animate-fade-up shrink-0 snap-start"
                  style={{ animationDelay: `${Math.min(i, 6) * 0.12}s` }}
                >
                  <article className="group w-[280px] rounded-[2rem] border border-sovereign-gold/15 bg-sovereign-black/70 p-6 backdrop-blur-xl transition-all duration-500 hover:-translate-y-1 hover:border-sovereign-gold/40 hover:shadow-[0_0_45px_rgba(197,160,89,0.12)] sm:w-[320px]">
                    <div className="flex items-center justify-between">
                      <Stars rating={review.rating} />
                      <Quote className="h-6 w-6 text-sovereign-gold/25" aria-hidden="true" />
                    </div>

                    <p className="mt-4 min-h-24 text-sm not-italic leading-relaxed text-foreground/85">
                      {review.comment}
                    </p>

                    <div className="mt-5 flex items-center justify-between gap-3 border-t border-sovereign-gold/10 pt-4">
                      <div className="flex items-center gap-2.5">
                        {/* الأحرف الأولى — بديل رابح عن الصور */}
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-sovereign-gold/25 bg-sovereign-gold/10 text-sm font-black text-sovereign-gold">
                          {review.reviewerName.charAt(0)}
                        </span>
                        <div>
                          <p className="flex items-center gap-1.5 text-sm font-bold">
                            {review.reviewerName}
                            {/* الصدق: شارة التحقق للموثّقين فقط — لا شارة افتراضية */}
                            {review.isVerified && (
                              <BadgeCheck
                                className="h-4 w-4 text-sovereign-gold"
                                aria-label="عميل موثّق"
                              />
                            )}
                          </p>
                          {month && (
                            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                              <CalendarDays className="h-3 w-3" />
                              {month}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-sovereign-gold/10 px-3 py-1 text-[10px] font-bold text-sovereign-gold">
                        {review.productName}
                      </span>
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
