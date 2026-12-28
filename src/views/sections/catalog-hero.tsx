"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Repeat, ShieldCheck, Truck } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { StatisticsBar } from "@/shared/components/sovereign/statistics-bar";
import { apiGet } from "@/lib/api-client";
import {
  shapePlatformStats,
  type PlatformStat,
  type PlatformStatsRaw,
} from "@/lib/platform-stats";

/**
 * CatalogHero — بطل الكتالوج (تكييف hero-ecosystem القديم للمنظومة الجديدة).
 *
 * لمسات القديم المنقولة (الموتيفات لا الألوان):
 * - نسيج الضجيج الدقيق (SVG turbulence بشفافية 3٪) فوق الخلفية.
 * - شبكة التدرّج الشعاعية الذهبية (gradient mesh) ثنائية البقع.
 * - العنوان بتدرّج ذهبي مقصوص (bg-clip-text من الفاتح للغامق).
 * - شارة الحالة الحيّة (نقطة زمردية + نص ذهبي متباعد).
 * - دخول متدرّج خالص CSS (animate-fade-up بتأخيرات متسلسلة).
 * - أعمدة المنظومة: رقائق زجاجية عائمة بمدد/تأخيرات مختلفة
 *   فوق خط مدار ذهبي — تبسيط CSS لموتيف بطاقات البينتو القديم.
 *
 * Phase K (صدق بصري): شريط الإحصاءات أرقامه حيّة من GET /api/stats
 * (مصحّة بصياغة shapePlatformStats) — لا أرقام تسويقية ثابتة.
 * أثناء التحميل وفشله يختفي الشريط كاملاً — لا رقم مُختلق ولا مكان فارغ مربك.
 */

/* نسيج الضجيج — نفس بيانات القديم حرفياً */
const NOISE_BG =
  "data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E";

/* أعمدة المنظومة — رقائق عائمة (وصف خدمي للمنظومة لا رقم إحصائي) */
const ECOSYSTEM_CHIPS = [
  { icon: Repeat, label: "كراء يومي مضمون" },
  { icon: ShieldCheck, label: "الدفع محتجز بالضمان" },
  { icon: Truck, label: "توصيل إلى 48 ولاية" },
] as const;

export function CatalogHero({ onBrowse }: { onBrowse?: () => void }) {
  // null = قيد التحميل أو فشل الجلب — الشريط يبقى مخفياً في الحالتين
  const [stats, setStats] = useState<PlatformStat[] | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    apiGet<PlatformStatsRaw>("/api/stats", { signal: ac.signal }).then((res) => {
      if (ac.signal.aborted) return;
      if (res.ok && res.data) setStats(shapePlatformStats(res.data));
      // فشل الجلب يترك null — الشريط يبقى مخفياً، لا أرقام ملفقة
    });
    return () => ac.abort();
  }, []);

  return (
    <section className="relative overflow-hidden px-4 pb-16 pt-16 sm:px-6 sm:pt-24 md:pb-20 md:pt-32">
      {/* ── طبقات الخلفية (لمسات القديم) ── */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 opacity-[0.03]"
        style={{
          backgroundImage: `url("${NOISE_BG}")`,
          backgroundRepeat: "repeat",
          backgroundSize: "128px 128px",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 opacity-[0.04]"
        style={{
          background:
            "radial-gradient(ellipse 60% 50% at 20% 20%, rgba(197,160,89,0.4), transparent), radial-gradient(ellipse 50% 40% at 80% 80%, rgba(223,189,132,0.3), transparent)",
        }}
      />
      {/* هالات ذهبية تتنفّس ببطء */}
      <div
        aria-hidden="true"
        className="animate-soft-pulse pointer-events-none absolute -top-24 left-[8%] h-56 w-56 rounded-full bg-sovereign-gold/10 blur-[110px]"
      />
      <div
        aria-hidden="true"
        className="animate-soft-pulse pointer-events-none absolute bottom-8 right-[6%] h-44 w-44 rounded-full bg-sovereign-gold-light/10 blur-[90px]"
        style={{ animationDelay: "1.6s" }}
      />

      <div className="relative z-10 mx-auto max-w-5xl text-center">
        {/* شارة الحالة الحيّة — لمسة القديم */}
        <div className="animate-fade-up mb-6 sm:mb-8">
          <div className="inline-flex items-center gap-2.5 rounded-full border border-sovereign-gold/20 bg-sovereign-gold/[0.06] px-4 py-1.5 sm:px-6 sm:py-2">
            <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-emerald-400" />
            <span className="whitespace-nowrap text-[11px] font-bold tracking-[0.12em] text-sovereign-gold/90 sm:text-xs">
              منظومة الكراء بالضمان
            </span>
            <span className="text-[10px] text-sovereign-gold/25" aria-hidden="true">
              ✦
            </span>
            <span className="whitespace-nowrap text-[11px] font-bold tracking-[0.08em] text-sovereign-gold/60 sm:text-xs">
              كراء · ضمان · توصيل
            </span>
          </div>
        </div>

        {/* العنوان — تدرّج ذهبي مقصوص (موتيف STANDARD القديم) */}
        <h1
          className="animate-fade-up text-4xl font-black not-italic leading-[1.05] tracking-tighter sm:text-6xl md:text-7xl"
          style={{ animationDelay: "0.08s" }}
        >
          <span className="inline-block bg-gradient-to-b from-sovereign-gold-light via-sovereign-gold to-sovereign-gold/70 bg-clip-text text-transparent">
            منظّومة التأجير السيادية
          </span>
        </h1>

        {/* السطر التابع */}
        <p
          className="animate-fade-up mt-4 text-xs font-bold uppercase not-italic tracking-[0.2em] text-sovereign-gold/50 sm:text-sm md:text-base"
          style={{ animationDelay: "0.16s" }}
        >
          حيث تُؤجَّر الثقة قبل كل شيء
        </p>

        {/* الوصف */}
        <p
          className="animate-fade-up mx-auto mt-6 max-w-2xl text-sm not-italic leading-relaxed text-foreground/80 sm:mt-8 sm:text-base md:text-lg"
          style={{ animationDelay: "0.24s" }}
        >
          استأجر ما تحتاجه — من الأزياء إلى المعدات — ضمن منظومة واحدة تدير الدفع
          والعقد والضمان بمعايير سيادية، دون أن تدفع ثمن ما لا تملكه.
        </p>

        {/* الدعوة الرئيسية */}
        <div
          className="animate-fade-up mt-8 flex flex-col items-center justify-center gap-3 sm:mt-10 sm:flex-row sm:gap-4"
          style={{ animationDelay: "0.32s" }}
        >
          <SovereignButton
            variant="primary"
            size="md"
            withShimmer
            className="group"
            onClick={onBrowse}
          >
            تصفّح الكتالوج
            <ArrowLeft className="h-4 w-4" />
          </SovereignButton>
        </div>

        {/* ── المنظومة الحيّة: رقائق عائمة فوق خط مدار ── */}
        <div className="relative mt-14 sm:mt-16 md:mt-20">
          <div
            aria-hidden="true"
            className="absolute inset-x-12 top-1/2 hidden h-px bg-gradient-to-l from-transparent via-sovereign-gold/20 to-transparent md:block"
          />
          <div className="relative flex flex-wrap items-center justify-center gap-4 sm:gap-6">
            {ECOSYSTEM_CHIPS.map((chip, i) => (
              <div
                key={chip.label}
                className="animate-fade-up"
                style={{ animationDelay: `${0.4 + i * 0.12}s` }}
              >
                {/* الدخول في الخارج + الطفو اللانهائي في الداخل (طبقتان لتفادي تعارض animation) */}
                <div
                  className="animate-sovereign-float flex min-h-11 items-center gap-3 rounded-full border border-sovereign-gold/20 bg-sovereign-obsidian/60 px-6 py-3 backdrop-blur-xl transition-colors duration-500 hover:border-sovereign-gold/50 hover:bg-sovereign-gold/5"
                  style={{
                    animationDelay: `${-i * 1.7}s`,
                    animationDuration: `${7 + i * 1.5}s`,
                  }}
                >
                  <chip.icon className="h-5 w-5 text-sovereign-gold" />
                  <span className="whitespace-nowrap text-sm font-bold text-foreground/90">
                    {chip.label}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* شريط إحصاءات المنصة — حيّ من القاعدة، يُعرض فقط عند وصول البيانات */}
        {stats && stats.length > 0 && (
          <div className="mx-auto mt-12 max-w-4xl sm:mt-16">
            <StatisticsBar stats={stats} />
          </div>
        )}
      </div>
    </section>
  );
}
