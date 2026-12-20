"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Activity, Users } from "lucide-react";
import { cn, formatNumber } from "@/lib/utils";

/**
 * ProductHeartbeat - Live Asset Activity Monitor.
 * Phase 13: Mastery Finalization.
 *
 * Features:
 * - Real-time active viewer count (polling كل 10 ثوانٍ).
 * - "Elite Pulse" animation for high-traffic assets.
 * - Arabic/English bilingual transparency.
 *
 * إصلاح الغرس: كان يتيمًا يعتمد analyticsApi (عميل المانح) و
 * useQuery — بلا QueryClientProvider في هذا التطبيق. الآن يجلب
 * مباشرة من /api/analytics/live/activity/[productId] (المسار
 * المنقول) بلا أي مكتبة وسيطة، فيعمل أينما رُكّب.
 */

interface ProductHeartbeatProps {
  productId: string | number;
  className?: string;
}

interface LiveData {
  activeUsers: number;
  totalViews: number;
}

export function ProductHeartbeat({ productId, className }: ProductHeartbeatProps) {
  const [activity, setActivity] = useState<LiveData | null>(null);

  // نبض 10 ثوانٍ — استطلاع مباشر من مسار النشاط الحي
  useEffect(() => {
    let alive = true;

    const load = () => {
      fetch(`/api/analytics/live/activity/${encodeURIComponent(String(productId))}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (alive && j && typeof j.activeUsers === "number") {
            setActivity({ activeUsers: j.activeUsers, totalViews: j.totalViews ?? 0 });
          }
        })
        .catch(() => {
          /* النبض صامت: فشل الاستطلاع لا يُعكّر واجهة المنتج */
        });
    };

    load();
    const timer = setInterval(load, 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [productId]);

  const activeViewers = activity?.activeUsers ?? 0;
  const totalViews = activity?.totalViews ?? 0;
  const isHot = activeViewers > 3;

  return (
    <div className={cn("flex items-center gap-6", className)} dir="rtl">

        {/* 1. The Pulse Orb */}
        <div className="relative flex items-center justify-center w-10 h-10">
            <motion.div
                animate={{
                    scale: isHot ? [1, 1.4, 1] : [1, 1.2, 1],
                    opacity: isHot ? [0.2, 0.5, 0.2] : [0.1, 0.3, 0.1]
                }}
                transition={{ repeat: Infinity, duration: isHot ? 1 : 2 }}
                className={cn(
                    "absolute inset-0 rounded-full blur-md",
                    isHot ? "bg-red-500" : "bg-sovereign-gold"
                )}
            />
            <Activity className={cn(
                "w-5 h-5 relative z-10",
                isHot ? "text-red-500 animate-pulse" : "text-sovereign-gold"
            )} />
        </div>

        {/* 2. Numeric Intel */}
        <div className="flex flex-col">
            <div className="flex items-center gap-3">
                <AnimatePresence mode="wait">
                    <motion.span
                        key={activeViewers}
                        initial={{ y: 5, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        className="text-lg font-black italic text-white/90 leading-none font-mono"
                    >
                        {activeViewers}
                    </motion.span>
                </AnimatePresence>
                <span className="text-[9px] font-black uppercase tracking-widest text-white/40">يشاهدون الآن</span>
            </div>
            <div className="flex items-center gap-2 mt-1">
                <Users className="w-3 h-3 text-white/20" />
                <span className="text-[8px] font-bold text-white/10 uppercase tracking-[0.2em] italic">
                   {formatNumber(totalViews)} Total Engagements
                </span>
            </div>
        </div>

        {/* 3. Status Tag */}
        {isHot && (
            <Badge className="bg-red-500/10 text-red-500 border-red-500/20 px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest animate-gold-pulse">
                High Demand
            </Badge>
        )}
    </div>
  );
}

function Badge({ children, className }: { children: React.ReactNode, className?: string }) {
    return (
        <div className={cn("inline-flex items-center border font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2", className)}>
            {children}
        </div>
    );
}
