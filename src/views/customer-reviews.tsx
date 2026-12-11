"use client";

import { BadgeCheck, MapPin, MessageCircle, Quote, Star } from "lucide-react";
import { cn } from "@/lib/utils";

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
 * - بيانات عرض ثابتة بأسماء جزائرية وتجارب كراء عربية (كما في القديم).
 *
 * الجديد: تمرير أفقي بتثبيت snap مع حجب تدرّجي للأطراف.
 */

interface DemoReview {
  id: string;
  name: string;
  city: string;
  rating: number;
  item: string;
  quote: string;
}

/* بيانات عرض ثابتة — تُستبدل لاحقاً بتقييمات حقيقية من الـAPI */
const DEMO_REVIEWS: DemoReview[] = [
  {
    id: "r1",
    name: "أمينة بن عمر",
    city: "الجزائر العاصمة",
    rating: 5,
    item: "قفطان مطرّز",
    quote:
      "استأجرت قفطاناً مطرّزاً لحفل زفاف أختي — الحالة كانت ممتازة والتسليم في الموعد بالضبط. من الحجز حتى الإرجاع، تجربة راقية بلا مثيل.",
  },
  {
    id: "r2",
    name: "يوسف مرابط",
    city: "وهران",
    rating: 5,
    item: "عدّة تصوير",
    quote:
      "كرّيت عدّة تصوير كاملة لأسبوع. الدفع بالضمان أراحني كثيراً — المال لم يُحرَّر للمالك إلا بعد استلامي كل شيء سليماً.",
  },
  {
    id: "r3",
    name: "خديجة رحماني",
    city: "قسنطينة",
    rating: 4,
    item: "مولّد كهربائي",
    quote:
      "مولّد كهربائي لمناسبة عائلية وصل يعمل بلا مشاكل، وخدمة العملاء ردّت على استفساري في دقائق عبر واتساب.",
  },
  {
    id: "r4",
    name: "رامي لعروسي",
    city: "سطيف",
    rating: 5,
    item: "أدوات مخيم",
    quote:
      "أدوات مخيم كاملة — خيمة ومواقد وإضاءة — بسعر معقول جداً مقارنة بالشراء. العقود الموقّعة رقمياً تُطمئن القلب.",
  },
  {
    id: "r5",
    name: "نسرين طالبي",
    city: "البليدة",
    rating: 4,
    item: "آلة خياطة",
    quote:
      "آلة خياطة صناعية لأسبوعين لتسليم طلب مستعجل. المبلغ احتُجز في الضمان وكل شيء كان واضحاً من البداية.",
  },
];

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

export function CustomerReviewsStrip() {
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

        {/* ── شريط التمرير الأفقي ── */}
        <div
          className="scrollbar-hide -mx-4 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6"
          style={{
            maskImage:
              "linear-gradient(to left, transparent, black 32px, black calc(100% - 32px), transparent)",
            WebkitMaskImage:
              "linear-gradient(to left, transparent, black 32px, black calc(100% - 32px), transparent)",
          }}
        >
          {DEMO_REVIEWS.map((review, i) => (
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
                  {review.quote}
                </p>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-sovereign-gold/10 pt-4">
                  <div className="flex items-center gap-2.5">
                    {/* الأحرف الأولى — بديل رابح عن صور الحرفيات في القديم */}
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-sovereign-gold/25 bg-sovereign-gold/10 text-sm font-black text-sovereign-gold">
                      {review.name.charAt(0)}
                    </span>
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-bold">
                        {review.name}
                        <BadgeCheck
                          className="h-4 w-4 text-sovereign-gold"
                          aria-label="عميل موثّق"
                        />
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                        <MapPin className="h-3 w-3" />
                        {review.city}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-sovereign-gold/10 px-3 py-1 text-[10px] font-bold text-sovereign-gold">
                    {review.item}
                  </span>
                </div>
              </article>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
