"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

/**
 * SovereignButton - The Button of Authority.
 *
 * Principles:
 * - Pill Shape: Absolute authority (999px radius).
 * - Airy Padding: Breathable interaction (12px x 32px standard).
 * - Slow Motion: [0.32, 0.72, 0, 1] Ease-out.
 *
 * P0: framer-motion (whileHover/whileTap) استُبدل بـ hover/active CSS —
 * نفس إحساس "الحركة الأخلاقية" بدون تحميل 815KB في المسار الحرج.
 */

interface SovereignButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
    children: React.ReactNode;
    variant?: "primary" | "secondary" | "danger" | "ghost" | "obsidian";
    size?: "sm" | "md" | "lg" | "xl";
    isLoading?: boolean;
    withShimmer?: boolean;
    href?: string;
}

const SovereignButton = React.forwardRef<HTMLButtonElement, SovereignButtonProps>(
    ({ className, variant = "primary", size = "md", isLoading, withShimmer = false, children, href, ...props }, ref) => {

        // Variants for ethical timing
        const variants = {
            primary: "bg-sovereign-gold text-sovereign-black border-sovereign-gold hover:bg-sovereign-gold-light",
            secondary: "bg-transparent border-sovereign-gold text-sovereign-gold hover:bg-sovereign-gold/10",
            danger: "bg-red-900/20 border-red-500 text-red-500 hover:bg-red-900/40",
            ghost: "bg-transparent border-transparent text-sovereign-gold hover:bg-sovereign-gold/5",
            obsidian: "bg-sovereign-obsidian text-sovereign-gold border-sovereign-gold/30 hover:border-sovereign-gold animate-gold-pulse",
        };

        // PILL & AIRY SIZES (Refined from skiLL Appendix)
        const sizes = {
            sm: "h-10 px-6 text-[10px] font-bold uppercase tracking-[0.2em] rounded-full",
            md: "h-14 px-10 text-xs font-black uppercase tracking-[0.25em] rounded-full",
            lg: "h-20 px-14 text-sm font-black uppercase tracking-[0.3em] rounded-full",
            xl: "h-24 px-16 text-lg font-black uppercase tracking-[0.4em] rounded-full",
        };

        // فرعان مصنوعان بجسم مشترك بدل any — href لا يُقبل على زر عادي
        const sharedClass = cn(
            "relative inline-flex items-center justify-center border-2 transition-all duration-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sovereign-gold disabled:pointer-events-none disabled:opacity-50 overflow-hidden",
            // "Ethical Motion" CSS — تكبير خفيف عند التحويم + ضغط عند اللمس
            "hover:scale-[1.02] hover:-translate-y-0.5 active:scale-[0.98]",
            variants[variant],
            sizes[size],
            className
        );
        const inner = (
            <>
                {/* Shimmer Effect for Primary Actions */}
                {variant === "primary" && withShimmer && !isLoading && (
                    <div className="absolute inset-0 -translate-x-full group-hover:animate-[shimmer_2s_infinite] bg-gradient-to-r from-transparent via-white/20 to-transparent z-10" />
                )}

                {isLoading ? (
                    <Loader2 className="me-2 h-5 w-5 animate-spin" />
                ) : null}
                <span className="relative z-20 flex items-center gap-3">
                    {children}
                </span>
            </>
        );

        return href ? (
            <Link ref={ref as React.Ref<HTMLAnchorElement>} href={href} className={sharedClass}>
                {inner}
            </Link>
        ) : (
            <button
                ref={ref as React.Ref<HTMLButtonElement>}
                disabled={isLoading || props.disabled}
                className={sharedClass}
                {...props}
            >
                {inner}
            </button>
        );

    }
);
SovereignButton.displayName = "SovereignButton";

export { SovereignButton };
