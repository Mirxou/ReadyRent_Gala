'use client';

import { Package, Users, Briefcase, Smile } from 'lucide-react';
import { GlassPanel } from '@/shared/components/sovereign/glass-panel';
import { useAnimatedCounter } from './animated-counter';
import { formatNumber } from '@/lib/utils';
import type { HomepageStats } from '@/lib/homepage-data';

// حركات الدخول CSS خالصة (animate-fade-up) — تعمل فور تحميل CSS
// دون جافاسكريبت، فلا تختفي المحتويات عند بطء الشبكة/iframe.

interface StatItem {
  value: number;
  suffix: string;
  label: string;
  icon: typeof Package;
}

function StatItem({ stat, index }: { stat: StatItem; index: number }) {
  const { count, ref } = useAnimatedCounter(stat.value);

  return (
    <div
      ref={ref}
      className="animate-fade-up text-center space-y-2"
      style={{ animationDelay: `${index * 0.12}s` }}
    >
      <div className="w-10 h-10 mx-auto rounded-xl bg-sovereign-gold/10 flex items-center justify-center text-sovereign-gold mb-2">
        <stat.icon className="w-5 h-5" />
      </div>
      <p className="text-3xl md:text-4xl font-black tracking-tighter text-sovereign-gold">
        {formatNumber(count)}<span className="text-xl">{stat.suffix}</span>
      </p>
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">{stat.label}</p>
    </div>
  );
}

export function StatisticsBar({ stats }: { stats: HomepageStats }) {
  const statItems: StatItem[] = [
    { value: stats.total_products, suffix: stats.total_products > 0 ? '+' : '', label: 'منتج', icon: Package },
    { value: stats.total_artisans, suffix: stats.total_artisans > 0 ? '+' : '', label: 'حرفية', icon: Users },
    { value: stats.total_services, suffix: stats.total_services > 0 ? '+' : '', label: 'خدمة', icon: Briefcase },
    { value: stats.total_users, suffix: stats.total_users > 0 ? '+' : '', label: 'عميل سعيد', icon: Smile },
  ];

  return (
    <section className="py-16 md:py-20 px-4">
      <div className="max-w-7xl mx-auto">
        <div className="animate-fade-up-section">
          <GlassPanel variant="gold" className="rounded-[2.5rem] p-8 md:p-10">
            <div className="relative z-10 grid grid-cols-2 md:grid-cols-4 gap-8 md:gap-4">
              {statItems.map((stat, i) => (
                <StatItem key={stat.label} stat={stat} index={i} />
              ))}
            </div>
          </GlassPanel>
        </div>
      </div>
    </section>
  );
}
