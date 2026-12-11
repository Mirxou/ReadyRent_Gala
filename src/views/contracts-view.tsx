"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  FileText,
  RefreshCw,
  ShieldCheck,
  Fingerprint,
  PenLine,
  Loader2,
  AlertCircle,
  XCircle,
  Scale,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";
import type { ContractDetail, ContractListItem } from "./types";
import { formatDZD } from "./types";

interface ContractsViewProps {
  refreshKey: number;
  onGoBookings: () => void;
}

const statusStyle: Record<string, string> = {
  draft: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  signed: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  finalized: "border-sovereign-gold/40 bg-sovereign-gold/10 text-sovereign-gold",
  expired: "border-red-400/30 bg-red-400/10 text-red-300",
};

/** عرض العقود — نقل حرفي لدورة العقد من القديم: مسودة → توقيع → إبرام. */
export function ContractsView({ refreshKey, onGoBookings }: ContractsViewProps) {
  const [items, setItems] = useState<ContractListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/contracts")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "خطأ");
        setItems(data.contracts ?? []);
        setError(null);
      })
      .catch(() => {
        setError("تعذّر تحميل العقود — حاول مجدداً");
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const openDetail = useCallback(async (id: string) => {
    setActionError(null);
    try {
      const res = await fetch(`/api/contracts/${id}`);
      const data = await res.json();
      if (!res.ok) {
        setActionError(data?.error ?? "تعذّر فتح العقد");
        return;
      }
      setDetail(data.contract);
    } catch {
      setActionError("تعذّر الاتصال بالخادم");
    }
  }, []);

  const sign = useCallback(
    async (id: string) => {
      setBusy(true);
      setActionError(null);
      try {
        const res = await fetch(`/api/contracts/${id}/sign`, { method: "POST" });
        const data = await res.json();
        if (!res.ok) {
          setActionError(data?.error ?? "تعذّر التوقيع");
          return;
        }
        await openDetail(id);
        load();
      } catch {
        setActionError("تعذّر الاتصال بالخادم");
      } finally {
        setBusy(false);
      }
    },
    [load, openDetail]
  );

  return (
    <section aria-label="عقود الإيجار" className="w-full max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-3 text-lg font-black text-white">
          <FileText className="h-5 w-5 text-sovereign-gold" />
          عقودي
          <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
            {items.length}
          </span>
        </h2>
        <button
          onClick={() => {
            setLoading(true);
            load();
          }}
          aria-label="تحديث العقود"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-white/50 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-4"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{actionError}</p>
        </div>
      )}

      {loading && items.length === 0 && (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-[24px] bg-white/10" />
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
          <Scale className="h-10 w-10 text-sovereign-gold/50" />
          <p className="text-sm font-bold text-white/60">لا توجد عقود بعد</p>
          <p className="text-xs text-white/40">
            يُنشأ عقد إيجار قانوني (9 بنود + بصمة SHA-256) تلقائياً مع كل حجز مؤكد
          </p>
          <SovereignButton variant="secondary" size="sm" onClick={onGoBookings}>
            اذهب لحجوزاتي
          </SovereignButton>
        </div>
      )}

      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => void openDetail(c.id)}
                className="w-full rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-4 text-right transition hover:border-sovereign-gold/30"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-white">
                      عقد «{c.productName ?? "منتج"}»
                    </p>
                    <p dir="ltr" className="text-[11px] font-bold text-white/40">
                      {c.startDate ?? "—"} ← {c.endDate ?? "—"} · {formatDZD(c.totalPrice)}
                    </p>
                    <p className="mt-1 text-[10px] font-bold text-white/35">
                      {c.viewerRole === "vendor"
                        ? `المستأجر: ${c.renterName ?? "—"}`
                        : `المؤجر: ${c.vendorName ?? "STANDARD.Rent"}`}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <span
                      className={cn(
                        "rounded-full border px-3 py-0.5 text-[10px] font-black",
                        statusStyle[c.status] ?? "border-white/20 bg-white/5 text-white/60"
                      )}
                    >
                      {c.statusAr}
                    </span>
                    {c.hasHash && (
                      <span className="flex items-center gap-1 text-[9px] font-black text-white/35">
                        <Fingerprint className="h-3 w-3 text-sovereign-gold/60" />
                        بصمة SHA-256
                      </span>
                    )}
                  </div>
                </div>
                {c.canSign && (
                  <span className="mt-2 flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[10px] font-black text-amber-300">
                    <PenLine className="h-3 w-3" />
                    بانتظار توقيعك — اضغط للتوقيع
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* ═══ نص العقد الكامل ═══ */}
      {detail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="نص العقد"
          className="fixed inset-0 z-50 flex items-center justify-center bg-sovereign-black/80 p-4 backdrop-blur-sm"
          onClick={() => setDetail(null)}
        >
          <div
            dir="rtl"
            className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-[28px] border border-sovereign-gold/25 bg-sovereign-obsidian/95 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/5 p-5">
              <h3 className="text-base font-black text-sovereign-gold">
                عقد إيجار «{detail.booking.productName ?? "منتج"}»
              </h3>
              <button
                onClick={() => setDetail(null)}
                aria-label="إغلاق العقد"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-white/50 hover:border-sovereign-gold/40 hover:text-sovereign-gold"
              >
                <XCircle className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {/* حالة + بصمة */}
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded-full border px-3 py-0.5 text-[10px] font-black",
                    statusStyle[detail.status] ?? "border-white/20 bg-white/5 text-white/60"
                  )}
                >
                  {detail.status === "draft"
                    ? "مسودة"
                    : detail.status === "signed"
                      ? "موقّع"
                      : detail.status === "finalized"
                        ? "مُبرم"
                        : "منتهي"}
                </span>
                {detail.verified === true && (
                  <span className="flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-0.5 text-[10px] font-black text-emerald-300">
                    <ShieldCheck className="h-3 w-3" />
                    البصمة موثّقة — النص سليم
                  </span>
                )}
                {detail.signedAt && (
                  <span className="text-[10px] font-bold text-white/40">
                    وُقّع في {new Date(detail.signedAt).toLocaleDateString("ar-DZ")}
                  </span>
                )}
              </div>

              {/* الأطراف */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {detail.parties.map((p) => (
                  <div
                    key={p.role}
                    className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
                  >
                    <p className="text-[10px] font-black uppercase tracking-widest text-white/35">
                      {p.role === "renter" ? "المستأجر" : "المؤجر"}
                    </p>
                    <p className="text-xs font-black text-white/85">{p.name}</p>
                    <p dir="ltr" className="text-[10px] text-white/40">{p.email}</p>
                    {p.signed && (
                      <p className="mt-1 flex items-center gap-1 text-[9px] font-black text-emerald-300">
                        <PenLine className="h-3 w-3" />
                        وقّع إلكترونياً
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* نص البنود */}
              {detail.terms && (
                <pre className="whitespace-pre-wrap rounded-2xl border border-white/10 bg-sovereign-black/50 p-4 font-sans text-[11px] font-bold leading-relaxed text-white/70">
                  {detail.terms}
                </pre>
              )}

              {/* البصمة */}
              {detail.contractHash && (
                <p
                  dir="ltr"
                  className="truncate rounded-xl border border-white/10 bg-white/[0.02] p-3 text-[9px] font-mono text-sovereign-gold/60"
                  title={detail.contractHash}
                >
                  SHA-256: {detail.contractHash}
                </p>
              )}
            </div>

            {/* توقيع */}
            {detail.status === "draft" && (
              <div className="border-t border-white/5 p-5">
                <SovereignButton
                  variant="primary"
                  size="md"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void sign(detail.id)}
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <PenLine className="h-4 w-4" />
                  )}
                  توقيع العقد إلكترونياً
                </SovereignButton>
                <p className="mt-2 text-center text-[10px] leading-relaxed text-white/35">
                  يُسجّل توقيعك مع عنوان IP والتاريخ ويُعتبر توقيعاً إلكترونياً معتمداً
                  وفق القانون 18-05
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
