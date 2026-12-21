"use client";

import * as React from "react";
import { cn, formatNumber } from "@/lib/utils";
import { formatDZD } from "@/lib/payments/dzd";

/**
 * AnimatedCounter — العدّاد السيادي (منقول من التطبيق القديم ومحسّن).
 *
 * لمسات القديم المحفوظة:
 * - العدّ التصاعدي من ٠ إلى القيمة عند التركيب (الموتيف الأصلي).
 * - تنسيق الأرقام بأسلوب التطبيق: أرقام غربية بفاصل آلاف المسافة (ar-DZ).
 *
 * التحسينات على القديم:
 * - requestAnimationFrame + تخفيف easeOutCubic بدل setInterval الخطي.
 * - احترام prefers-reduced-motion (القيمة النهائية فوراً).
 * - الأرقام deterministic عبر formatNumber لتفادي عدم تطابق الترطيب
 *   (القيمة الابتدائية ٠ لا تتأثر بمحلية الخادم/المتصفح).
 *
 * العملة: عند suffix="دج" يُستخدم formatDZD الرسمي للتطبيق
 * ("1 250 دج") — نفس بصمة الأرقام المالية في كل النظام.
 */

/** لاحقة العملة الرسمية في التطبيق */
const CURRENCY_SUFFIX = "دج";

export interface AnimatedCounterProps {
  /** القيمة النهائية للعدّاد */
  value: number;
  prefix?: string;
  suffix?: string;
  /** مدة العدّ بالميلي ثانية — افتراضياً 1200ms */
  duration?: number;
  className?: string;
}

export function AnimatedCounter({
  value,
  prefix = "",
  suffix = "",
  duration = 1200,
  className,
}: AnimatedCounterProps) {
  const [display, setDisplay] = React.useState(0);

  React.useEffect(() => {
    const target = Number.isFinite(value) ? Math.round(value) : 0;
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let raf = 0;

    if (prefersReduced || duration <= 0 || target === 0) {
      // القيمة النهائية فوراً — داخل ردّ rAF (لا تحديث حالة متزامن في الأثر)
      raf = requestAnimationFrame(() => setDisplay(target));
      return () => cancelAnimationFrame(raf);
    }

    const startedAt = performance.now();

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      // easeOutCubic — إيقاع "الحركة الأخلاقية" المتسارع ثم المطمئن
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(target * eased));
      if (progress < 1) raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  const isCurrency = suffix === CURRENCY_SUFFIX;

  // العملة: تنسيق التطبيق الرسمي formatDZD؛ غير العملة: formatNumber + اللاحقة كما وردت
  const liveText = isCurrency
    ? formatDZD(display)
    : `${prefix}${formatNumber(display)}${suffix}`;

  // نسخة قارئ الشاشة: القيمة النهائية مرة واحدة (بدون إزعاج العدّ السريع)
  const srText = isCurrency
    ? `${formatNumber(value)} ${CURRENCY_SUFFIX}`
    : `${prefix}${formatNumber(value)}${suffix}`;

  return (
    <span className={cn("tabular-nums", className)}>
      <span aria-hidden="true">{liveText}</span>
      <span className="sr-only">{srText}</span>
    </span>
  );
}
