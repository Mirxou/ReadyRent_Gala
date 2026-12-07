'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { SovereignButton } from '@/shared/components/sovereign/sovereign-button';
import { SovereignSparkle } from '@/shared/components/sovereign/sovereign-sparkle';

// حركات الدخول CSS خالصة (animate-fade-up) — تعمل فور تحميل CSS
// دون جافاسكريبت، فلا تختفي المحتويات عند بطء الشبكة/iframe.

export function CTASection() {
  return (
    <section className="py-24 md:py-40 px-4 relative overflow-hidden">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] md:w-[900px] h-[600px] md:h-[900px] bg-sovereign-gold/10 rounded-full blur-[160px] opacity-20 animate-pulse pointer-events-none" />

      <div className="max-w-4xl mx-auto text-center relative z-10 space-y-8 md:space-y-12">
        <div className="animate-fade-up">
          <SovereignSparkle active={true}>
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-sovereign-gold/60 mb-6">الانضمام مجاني</p>
          </SovereignSparkle>
        </div>

        <h2 className="animate-fade-up text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-black tracking-tighter leading-tight" style={{ animationDelay: '0.12s' }}>
          انضمي إلى عالم{' '}
          <span className="text-sovereign-gold">STANDARD</span>{' '}
          اليوم
        </h2>

        <p className="animate-fade-up text-base md:text-xl text-muted-foreground font-light max-w-2xl mx-auto leading-relaxed" style={{ animationDelay: '0.24s' }}>
          سجّلي الآن واكتشفي عالماً من الفخامة والخدمات المتميزة. منصة متكاملة تجمع بين الكراء الفاخر وخدمات المناسبات والسوق المحلي.
        </p>

        <div className="animate-fade-up flex flex-col sm:flex-row items-center justify-center gap-4 pt-4" style={{ animationDelay: '0.36s' }}>
          <Link href="/register">
            <SovereignButton size="lg" variant="primary" className="h-16 px-12 text-sm rounded-full shadow-2xl shadow-sovereign-gold/20" withShimmer>
              سجّلي الآن مجاناً
              <ArrowLeft className="w-5 h-5" />
            </SovereignButton>
          </Link>
          <Link href="/products">
            <SovereignButton size="lg" variant="secondary" className="h-16 px-12 text-sm rounded-full">
              تصفّحي المنتجات
            </SovereignButton>
          </Link>
        </div>
      </div>
    </section>
  );
}
