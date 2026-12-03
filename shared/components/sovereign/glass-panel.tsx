"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * GlassPanel - The Container of Clarity.
 * Refined for Phase 11: Sovereign Mastery (Pill & Airy Standard).
 *
 * Principles:
 * - Airy Spacing: 32px (p-8) padding as default.
 * - Deep Radius: 40px (rounded-[40px]) for that premium feel.
 * - Glassmorphism: High blur, ultra-low opacity.
 *
 * ملاحظة: الدخول الآن عبر CSS خالصة (animate-fade-up من globals.css)
 * وليس framer-motion — الحركة السابقة كانت تُرسِل الحاوية من الخادم بحالة
 * opacity:0 فتبدو الصفحة فارغة إذا تأخر الجافاسكريبت (شبكة بطيئة/iframe).
 */

// framer-motion-only keys we strip from incoming props (legacy callers)
const MOTION_ONLY_KEYS = [
  "initial", "animate", "exit", "variants", "transition",
  "whileInView", "whileHover", "whileTap", "whileDrag",
  "viewport", "layout", "layoutId", "drag", "dragConstraints",
  "onViewportEnter", "onViewportLeave", "custom",
] as const;

interface GlassPanelProps extends Omit<React.ComponentPropsWithoutRef<"div">, "children"> {
    gradientBorder?: boolean;
    children?: React.ReactNode;
    variant?: "default" | "obsidian" | "gold";
    animate?: boolean;
}

const GlassPanel = React.forwardRef<HTMLDivElement, GlassPanelProps>(
    ({ className, children, gradientBorder = false, variant = "default", animate = true, ...props }, ref) => {

        const variants = {
            default: "bg-card border-border shadow-xl",
            obsidian: "bg-card border-sovereign-gold/20 shadow-lg backdrop-blur-2xl dark:shadow-[0_0_50px_rgba(0,0,0,0.5)]",
            gold: "bg-sovereign-gold/5 border-sovereign-gold/30",
        };

        // Strip any legacy framer-motion props so they don't leak to the DOM
        const rest = props as Record<string, unknown>;
        for (const key of MOTION_ONLY_KEYS) {
            delete rest[key];
        }

        return (
            <div
                ref={ref}
                className={cn(
                    animate && "animate-fade-up",
                    "relative overflow-hidden rounded-[40px] backdrop-blur-2xl border p-8",
                    variants[variant],
                    className
                )}
                {...(rest as React.ComponentPropsWithoutRef<"div">)}
            >
                {/* Internal Glow for Obsidian variant */}
                {variant === "obsidian" && (
                    <div className="absolute top-0 right-0 w-64 h-64 bg-sovereign-gold/5 rounded-full blur-[100px] -mr-32 -mt-32 pointer-events-none" />
                )}

                {/* Gradient Border Overlay (Optional) */}
                {gradientBorder && (
                    <div className="absolute inset-0 rounded-[40px] p-[2px] bg-gradient-to-br from-sovereign-gold/40 via-transparent to-sovereign-gold/10 -z-10"
                         style={{ maskImage: 'linear-gradient(black, black) content-box, linear-gradient(black, black)', maskComposite: 'exclude' }} />
                )}

                <div className="relative z-10 w-full h-full">
                    {children}
                </div>
            </div>
        );
    }
);
GlassPanel.displayName = "GlassPanel";

export { GlassPanel };
