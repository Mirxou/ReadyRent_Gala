"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { AnimatedCounter } from "./animated-counter";

/**
 * StatisticsBar — شريط الإحصاءات السيادي (منقول من التطبيق القديم).
 *
 * لمسات القديم المحفوظة:
 * - خلايا العدّادات المتحركة (AnimatedCounter) بأرقام ذهبية ضخمة.
 * - دخول متدرّج خالص CSS (animate-fade-up بتأخير 0.12s لكل خلية).
 * - هيكل الزجاج الذهبي (نفس روح GlassPanel variant="gold"
 *   لكن CSS خالص — بلا framer-motion).
 * - فاصل شعري ذهبي متلاشٍ الأطراف بين الخلايا (ترقية للموتيف).
 *
 * التصميم: صفّان على الجوال (grid-cols-2) ثم شريط أفقي بفواصل
 * عمودية من md فصاعداً.
 */

export interface SovereignStat {
  value: number;
  suffix?: string;
  label: string;
}

interface StatisticsBarProps {
  stats: SovereignStat[];
  className?: string;
}

export function StatisticsBar({ stats, className }: StatisticsBarProps) {
  if (stats.length === 0) return null;

  return (
    <div
      className={cn(
        "animate-fade-up-section card-glass rounded-[2.5rem] px-6 py-8 sm:px-10 sm:py-10",
        className
      )}
    >
      <div className="grid grid-cols-2 items-center md:flex md:items-stretch">
        {stats.map((stat, i) => (
          <React.Fragment key={`${stat.label}-${i}`}>
            {/* فاصل ذهبي متلاشٍ الأطراف — ظاهر في الصف الأفقي فقط */}
            {i > 0 && (
              <div
                aria-hidden="true"
                className="my-8 hidden w-px shrink-0 self-stretch bg-gradient-to-b from-transparent via-sovereign-gold/25 to-transparent md:block"
              />
            )}
            <div
              className="animate-fade-up px-3 py-4 text-center md:flex-1"
              style={{ animationDelay: `${i * 0.12}s` }}
            >
              <p className="text-3xl font-black tracking-tighter text-sovereign-gold md:text-4xl">
                <AnimatedCounter value={stat.value} suffix={stat.suffix ?? ""} />
              </p>
              <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground md:text-xs">
                {stat.label}
              </p>
            </div>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}
