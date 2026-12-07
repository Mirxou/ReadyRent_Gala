"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ShieldCheck,
  Wallet as WalletIcon,
  RefreshCw,
  AlertCircle,
  Receipt,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { WalletData } from "./types";
import { formatDZD } from "./types";

interface WalletViewProps {
  refreshKey: number;
  onLoaded?: (walletBalance: number) => void;
}

export function WalletView({ refreshKey, onLoaded }: WalletViewProps) {
  const [data, setData] = useState<WalletData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/wallet")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
        onLoaded?.(json.walletBalance);
      })
      .catch(() => {
        setError("تعذّر تحميل المحفظة — حاول مجدداً");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [onLoaded]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return (
    <section aria-label="المحفظة والمعاملات" className="w-full max-w-4xl space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-3 text-lg font-black text-white">
          <WalletIcon className="h-5 w-5 text-sovereign-gold" />
          المحفظة السيادية
        </h2>
        <button
          onClick={() => {
            setLoading(true);
            load();
          }}
          aria-label="تحديث المحفظة"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-white/50 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {loading && !data && (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full rounded-[32px] bg-white/10" />
          <Skeleton className="h-64 w-full rounded-[24px] bg-white/10" />
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-6">
          <AlertCircle className="h-5 w-5 text-red-400" />
          <p className="text-sm font-bold text-red-300">{error}</p>
        </div>
      )}

      {data && (
        <>
          {/* Balance cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="relative overflow-hidden rounded-[32px] border border-sovereign-gold/25 bg-gradient-to-br from-sovereign-obsidian to-sovereign-black p-6">
              <div className="animate-[gold-pulse_3s_ease-in-out_infinite] absolute inset-0" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                رصيد المحفظة
              </span>
              <p className="mt-2 text-3xl font-black text-sovereign-gold">
                {formatDZD(data.walletBalance)}
              </p>
            </div>
            <div className="rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 p-6">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                محتجز في الضمان
              </span>
              <p className="mt-2 flex items-center gap-2 text-2xl font-black text-white">
                <ShieldCheck className="h-5 w-5 text-sovereign-gold/70" />
                {formatDZD(data.escrowHeld)}
              </p>
              <p className="mt-1 text-[10px] text-white/35">
                عبر {data.activeEscrowCount} حجز نشط
              </p>
            </div>
            <div className="rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 p-6">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                درجة الثقة
              </span>
              <p className="mt-2 text-2xl font-black text-white">{data.trustScore} / 100</p>
            </div>
          </div>

          {/* Ledger */}
          <div className="rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-5">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-black text-white/80">
              <Receipt className="h-4 w-4 text-sovereign-gold" />
              سجل المعاملات
            </h3>

            {data.transactions.length === 0 ? (
              <p className="py-8 text-center text-xs font-bold text-white/40">
                لا توجد معاملات بعد — أنشئ حجزاً لترى الضمان هنا
              </p>
            ) : (
              <ul className="max-h-96 space-y-2 overflow-y-auto pl-1">
                {data.transactions.map((t) => {
                  const isEscrow = t.type.startsWith("ESCROW_");
                  const isIn =
                    t.type === "INCOME" ||
                    t.type === "DEPOSIT" ||
                    t.type === "ESCROW_REFUNDED" ||
                    t.type === "ESCROW_RELEASED";
                  return (
                    <li
                      key={t.id}
                      className="flex items-center gap-4 rounded-2xl border border-white/5 bg-white/[0.02] p-4"
                    >
                      <span
                        className={cn(
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border",
                          isEscrow
                            ? "border-sovereign-gold/30 bg-sovereign-gold/10 text-sovereign-gold"
                            : isIn
                              ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                              : "border-white/15 bg-white/5 text-white/60"
                        )}
                      >
                        {isEscrow ? (
                          <ShieldCheck className="h-4 w-4" />
                        ) : isIn ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-black text-white/85">
                          {t.typeLabel}
                        </p>
                        <p className="truncate text-[11px] text-white/40">
                          {t.note ?? "—"}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 text-sm font-black",
                          isIn ? "text-emerald-300" : "text-white/70"
                        )}
                        dir="ltr"
                      >
                        {isIn ? "+" : "−"}
                        {formatDZD(t.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
