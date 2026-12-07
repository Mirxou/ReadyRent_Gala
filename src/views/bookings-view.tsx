"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  PackageOpen,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  Clock,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { BookingItem } from "./types";
import { formatDZD, STATUS_LABELS, ESCROW_LABELS } from "./types";

interface BookingsViewProps {
  refreshKey: number;
}

const statusStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  confirmed: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  active: "border-sovereign-gold/40 bg-sovereign-gold/10 text-sovereign-gold",
  completed: "border-white/20 bg-white/5 text-white/60",
  cancelled: "border-red-400/30 bg-red-400/10 text-red-300",
};

export function BookingsView({ refreshKey }: BookingsViewProps) {
  const [items, setItems] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/bookings")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "خطأ");
        setItems(data.bookings ?? []);
        setError(null);
      })
      .catch(() => {
        setError("تعذّر تحميل الحجوزات — حاول مجدداً");
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return (
    <section aria-label="حجوزاتي" className="w-full max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-3 text-lg font-black text-white">
          <CalendarDays className="h-5 w-5 text-sovereign-gold" />
          حجوزاتي
          <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
            {items.length}
          </span>
        </h2>
        <button
          onClick={() => {
            setLoading(true);
            load();
          }}
          aria-label="تحديث الحجوزات"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-white/50 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {loading && items.length === 0 && (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-[24px] bg-white/10" />
          ))}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-6">
          <AlertCircle className="h-5 w-5 text-red-400" />
          <p className="text-sm font-bold text-red-300">{error}</p>
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-[28px] border border-white/10 bg-white/[0.02] p-12 text-center">
          <PackageOpen className="h-10 w-10 text-sovereign-gold/50" />
          <p className="text-sm font-bold text-white/60">لا توجد حجوزات بعد</p>
          <p className="text-xs text-white/40">
            تصفّح الكتالوج واحجز أول قطعة — المبلغ يبقى في الضمان حتى إتمام الإيجار
          </p>
        </div>
      )}

      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map((b) => (
            <li
              key={b.id}
              className="flex flex-col gap-4 rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-4 transition hover:border-sovereign-gold/30 sm:flex-row sm:items-center"
            >
              {/* Thumb */}
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-white/5">
                {b.productImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={b.productImage}
                    alt={b.productName ?? "منتج"}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <PackageOpen className="h-6 w-6 text-white/20" />
                  </div>
                )}
              </div>

              {/* Info */}
              <div className="flex-1 space-y-1.5">
                <p className="text-sm font-black text-white">
                  {b.productName ?? "منتج"}
                </p>
                <p dir="ltr" className="flex items-center gap-1.5 text-[11px] font-bold text-white/45">
                  <Clock className="h-3 w-3" />
                  {b.startDate ?? "—"} ← {b.endDate ?? "—"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <span
                    className={cn(
                      "rounded-full border px-3 py-0.5 text-[10px] font-black",
                      statusStyle[b.status] ?? "border-white/20 bg-white/5 text-white/60"
                    )}
                  >
                    {STATUS_LABELS[b.status] ?? b.status}
                  </span>
                  <span className="flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-3 py-0.5 text-[10px] font-black text-white/55">
                    <ShieldCheck className="h-3 w-3 text-sovereign-gold/70" />
                    {ESCROW_LABELS[b.escrowStatus] ?? b.escrowStatus}
                  </span>
                  {b.size && (
                    <span className="rounded-full border border-white/10 px-3 py-0.5 text-[10px] font-bold text-white/50">
                      مقاس {b.size}
                    </span>
                  )}
                </div>
              </div>

              {/* Total */}
              <div className="text-left sm:text-center">
                <span className="block text-[9px] font-black uppercase tracking-[0.15em] text-white/35">
                  الإجمالي
                </span>
                <span className="text-base font-black text-sovereign-gold">
                  {formatDZD(b.totalPrice)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
