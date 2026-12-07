'use client';

import { MessageCircle } from 'lucide-react';
import { GlassPanel } from '@/shared/components/sovereign/glass-panel';
import { SovereignGlow } from '@/shared/components/sovereign/sovereign-sparkle';
import { ReviewList } from '@/components/reviews/review-list';
import type { HomepageReview } from '@/lib/homepage-data';

// حركات الدخول CSS خالصة (animate-fade-up) — تعمل فور تحميل CSS
// دون جافاسكريبت، فلا تختفي المحتويات عند بطء الشبكة/iframe.

export function CustomerReviews({ reviews }: { reviews: HomepageReview[] }) {
  if (reviews.length === 0) {
    return (
      <section className="py-20 md:py-28 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="animate-fade-up text-center mb-14 md:mb-16">
            <div className="mb-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-sovereign-gold/10 flex items-center justify-center text-sovereign-gold mb-4">
                <MessageCircle className="w-7 h-7" />
              </div>
            </div>
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-sovereign-gold/60 mb-3">
              تقييمات العملاء
            </p>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tighter">
              ماذا يقول <span className="text-sovereign-gold">عملاؤنا</span>
            </h2>
            <div className="mt-4">
              <SovereignGlow color="gold" intensity="low">
                <div className="h-1 w-24 bg-sovereign-gold/60 mx-auto rounded-full" />
              </SovereignGlow>
            </div>
          </div>
          <div className="text-center py-16 text-muted-foreground">
            <MessageCircle className="w-12 h-12 mx-auto mb-4 opacity-30" />
            <p className="text-lg font-bold">لا توجد تقييمات حالياً</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="py-20 md:py-28 px-4">
      <div className="max-w-7xl mx-auto">
        <div className="animate-fade-up text-center mb-14 md:mb-16">
          <div className="mb-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-sovereign-gold/10 flex items-center justify-center text-sovereign-gold mb-4">
              <MessageCircle className="w-7 h-7" />
            </div>
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.4em] text-sovereign-gold/60 mb-3">
            تقييمات العملاء
          </p>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tighter">
            ماذا يقول <span className="text-sovereign-gold">عملاؤنا</span>
          </h2>
          <div className="mt-4">
            <SovereignGlow color="gold" intensity="low">
              <div className="h-1 w-24 bg-sovereign-gold/60 mx-auto rounded-full" />
            </SovereignGlow>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {reviews.map((review, i) => (
            <div
              key={review.id}
              className="animate-fade-up"
              style={{ animationDelay: `${Math.min(i, 6) * 0.12}s` }}
            >
              <GlassPanel
                variant="obsidian"
                className="p-6 hover:border-sovereign-gold/30 transition-all duration-500 rounded-[2rem] h-full"
              >
                <div className="relative z-10">
                  {/* ReviewList expects the original shape with user relation */}
                  <ReviewList reviews={[review as unknown as Parameters<typeof ReviewList>[0]['reviews'][0]]} />
                </div>
              </GlassPanel>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
