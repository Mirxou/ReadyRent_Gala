"use client";

import * as React from "react";
import { ShieldCheck, FileSignature, Landmark, Umbrella } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * TransactionShield — «درع المعاملة السيادي»
 * (12-COMPETITIVE §7 بند 5 + 13-GLOBAL-APPS §9 بند 5):
 * تسمية موحّدة لحزمة الحماية تحت علامة واحدة (درس Airbnb «AirCover» /
 * eBay «Money Back Guarantee») — عبارة واحدة واضحة على مستوى المنتج:
 * «عقد موقّع ومال محتجز حتى تسليم موثّق».
 * المظلة تجمع: العقد الموثّق (بصمة SHA-256) + ضمان احتجاز المبلغ +
 * التأمين الاختياري — بلا أي شرط إضافي.
 */

interface TransactionShieldProps {
    /** حجم البطاقة */
    size?: "sm" | "md";
    /** إظهار سطر البنود الثلاثة تحت العبارة */
    showPillars?: boolean;
    className?: string;
}

const PILLARS: { icon: React.ElementType; label: string; note: string }[] = [
  {
    icon: FileSignature,
    label: "عقد موقّع ببصمة SHA-256",
    note: "وثيقة قانونية قابلة للطباعة",
  },
  {
    icon: Landmark,
    label: "المال محتجز في الضمان",
    note: "لا يُحرَّر إلا بعد تسليم موثّق",
  },
  {
    icon: Umbrella,
    label: "تأمين تلف اختياري",
    note: "يُضاف وقت الحجز",
  },
];

export function TransactionShield({
  size = "md",
  showPillars = false,
  className,
}: TransactionShieldProps) {
  return (
    <div
      dir="rtl"
      className={cn(
        "rounded-2xl border border-sovereign-gold/25 bg-gradient-to-l from-sovereign-gold/[0.08] to-transparent",
        size === "md" ? "p-4" : "px-3 py-2",
        className
      )}
      role="note"
      aria-label="درع المعاملة السيادي — حزمة الحماية"
    >
      <div className="flex items-center gap-2.5">
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sovereign-gold/30 bg-sovereign-gold/10">
          <ShieldCheck className="h-[18px] w-[18px] text-sovereign-gold" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-black tracking-wide text-sovereign-gold">
            درع المعاملة السيادي
          </p>
          <p
            className={cn(
              "font-bold leading-snug text-white/85",
              size === "md" ? "text-[13px]" : "text-[11px]"
            )}
          >
            عقد موقّع ومال محتجز حتى تسليم موثّق
          </p>
        </div>
      </div>

      {showPillars && (
        <ul className="mt-3 grid gap-2 border-t border-sovereign-gold/15 pt-3 sm:grid-cols-3">
          {PILLARS.map((p) => (
            <li key={p.label} className="flex items-start gap-2">
              <p.icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sovereign-gold/70" />
              <div>
                <p className="text-[10.5px] font-black leading-tight text-white/80">
                  {p.label}
                </p>
                <p className="text-[9.5px] leading-tight text-white/40">{p.note}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
