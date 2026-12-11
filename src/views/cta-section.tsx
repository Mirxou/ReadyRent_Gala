"use client";

import { ArrowLeft } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";

/**
 * CtaSection — شريط الدعوة الختامي (تكييف cta-section القديم).
 *
 * لمسات القديم المنقولة:
 * - نطاق متدرّج بعرض كامل بلمسة ذهبية خافتة + حد ذهبي علوي/سفلي.
 * - هالة ذهبية عملاقة نابضة في المركز (600-900px بضباب 160px).
 * - السطر العلوي المتباعد "الانضمام مجاني" + عنوان بلمسة ذهبية.
 * - دخول متدرّج خالص CSS (animate-fade-up بتأخيرات متسلسلة).
 * - زر SovereignButton كبير مع بريق shimmer عند التحويم.
 */

export function CtaSection({ onCta }: { onCta?: () => void }) {
  return (
    <section className="relative w-full overflow-hidden border-y border-sovereign-gold/15 px-4 py-20 sm:px-6 md:py-28">
      {/* الشريط المتدرّج — أصل الذهب جهة بداية القراءة في RTL */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-l from-sovereign-gold/[0.08] via-sovereign-gold/[0.03] to-transparent"
      />
      {/* الهالة الذهبية العملاقة النابضة — موتيف القديم */}
      <div
        aria-hidden="true"
        className="animate-soft-pulse pointer-events-none absolute left-1/2 top-1/2 h-[600px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sovereign-gold/10 opacity-20 blur-[160px] md:h-[900px] md:w-[900px]"
      />

      <div className="relative z-10 mx-auto max-w-3xl space-y-6 text-center md:space-y-8">
        <p
          className="animate-fade-up text-[10px] font-black uppercase tracking-[0.4em] text-sovereign-gold/60"
        >
          الانضمام مجاني
        </p>

        <h2
          className="animate-fade-up text-3xl font-black not-italic leading-tight tracking-tighter sm:text-4xl md:text-5xl lg:text-6xl"
          style={{ animationDelay: "0.12s" }}
        >
          انضم إلى <span className="text-sovereign-gold">منظومة التأجير السيادية</span> اليوم
        </h2>

        <p
          className="animate-fade-up mx-auto max-w-2xl text-sm not-italic leading-relaxed text-muted-foreground sm:text-base md:text-lg"
          style={{ animationDelay: "0.24s" }}
        >
          سجّل خلال دقيقة واستأجر ما تحتاجه بثقة — مبلغك يبقى محتجزاً في الضمان
          حتى تستلم منتجك سليماً، والعقد يوقَّع رقمياً في الحال.
        </p>

        <div
          className="animate-fade-up flex flex-col items-center justify-center gap-4 pt-2 sm:flex-row"
          style={{ animationDelay: "0.36s" }}
        >
          <SovereignButton
            variant="primary"
            size="lg"
            withShimmer
            className="group"
            onClick={onCta}
          >
            سجّل الآن مجاناً
            <ArrowLeft className="h-5 w-5" />
          </SovereignButton>
        </div>
      </div>
    </section>
  );
}
