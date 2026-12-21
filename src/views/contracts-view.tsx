"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FileText,
  RefreshCw,
  ShieldCheck,
  Fingerprint,
  PenLine,
  AlertCircle,
  XCircle,
  Scale,
  Printer,
  Globe,
  Clock,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";
import type { ContractDetail, ContractListItem, ContractSignatureData } from "./types";
import { formatDZD } from "@/lib/payments/dzd";
import { ContractTimeline } from "./contracts/contract-timeline";
import { ContractPrint } from "./contracts/contract-print";
import { SignaturePad } from "./contracts/signature-pad";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";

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

const statusLabel: Record<string, string> = {
  draft: "مسودة",
  signed: "موقّع",
  finalized: "مُبرم — إبرام العقد",
  expired: "منتهي",
};

/** تفسير حِمل التوقيع الحقيقي (IP + زمن) من الحقل الخام */
function parseSignature(raw: string | null): ContractSignatureData | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ContractSignatureData;
  } catch {
    return null;
  }
}

/** عرض العقود — دورة العقد الكاملة من القديم: مسودة → توقيع حقيقي → إبرام + طباعة الوثيقة */
export function ContractsView({ refreshKey, onGoBookings }: ContractsViewProps) {
  const [items, setItems] = useState<ContractListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [signingPad, setSigningPad] = useState(false);

  // قفل تمرير الخلفية طالما حوار العقد مفتوح (التوقيع والطباعة بقفل خاص أعلى)
  useBodyScrollLock(Boolean(detail) && !printing);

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
    async (
      id: string,
      result: { image: string; type: "drawn" | "typed"; typedName?: string } | null
    ): Promise<boolean> => {
      setBusy(true);
      setActionError(null);
      try {
        const res = await fetch(`/api/contracts/${id}/sign`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            result
          ? {
              signatureImage: result.image,
              signatureType: result.type,
              typedName: result.typedName ?? null,
            }
          : {}
          ),
        });
        const data = await res.json();
        if (!res.ok) {
          setActionError(data?.error ?? "تعذّر التوقيع");
          return false;
        }
        await openDetail(id);
        load();
        return true;
      } catch {
        setActionError("تعذّر الاتصال بالخادم");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load, openDetail]
  );

  const rawSignature = detail?.renterSignature ?? null;
  const signature = useMemo(() => parseSignature(rawSignature), [rawSignature]);

  const rawTerms = detail?.terms ?? null;
  const termSections = useMemo(() => {
    if (!rawTerms) return [];
    return rawTerms
      .split("\n\n---\n\n")
      .map((s) => s.trim())
      .filter(Boolean);
  }, [rawTerms]);

  return (
    <section aria-label="عقود الإيجار وإبرام العقد" className="w-full max-w-4xl space-y-4">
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
                        : `المؤجر: ${c.vendorName ?? "STANDARD"}`}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <span
                      className={cn(
                        "rounded-full border px-3 py-0.5 text-[10px] font-black",
                        statusStyle[c.status] ?? "border-white/20 bg-white/5 text-white/60"
                      )}
                    >
                      {statusLabel[c.status] ?? c.status}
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
                    بانتظار توقيعك — اضغط للتفاصيل والتوقيع
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* ═══ العرض الموسّع للعقد: الوثيقة + الخط الزمني ═══ */}
      {detail && !printing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="نص العقد وإبرامه"
          className="fixed inset-0 z-50 overflow-y-auto bg-sovereign-black/80 backdrop-blur-sm"
          onClick={() => setDetail(null)}
        >
          {/* pt-site-header: البطاقة تبدأ تحت الهيدر اللاصق (z-[80]) الباقي فوق الحوار */}
          <div className="flex min-h-full items-start justify-center p-4 pt-site-header sm:items-center sm:p-6 sm:pt-site-header">
          <div
            dir="rtl"
            className="flex w-full max-w-4xl flex-col rounded-[28px] border border-sovereign-gold/25 bg-sovereign-obsidian/95 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/5 p-5">
              <div>
                <h3 className="text-base font-black text-sovereign-gold">
                  عقد إيجار «{detail.booking.productName ?? "منتج"}»
                </h3>
                <p className="mt-1 text-[10px] font-bold text-white/40">
                  {statusLabel[detail.status] ?? detail.status} · وثيقة قانونية ببصمة SHA-256
                </p>
              </div>
              <button
                onClick={() => setDetail(null)}
                aria-label="إغلاق العقد"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-white/50 hover:border-sovereign-gold/40 hover:text-sovereign-gold"
              >
                <XCircle className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* حالة + بصمة + توقيع */}
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded-full border px-3 py-0.5 text-[10px] font-black",
                    statusStyle[detail.status] ?? "border-white/20 bg-white/5 text-white/60"
                  )}
                >
                  {statusLabel[detail.status] ?? detail.status}
                </span>
                {detail.verified === true && (
                  <span className="flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-0.5 text-[10px] font-black text-emerald-300">
                    <ShieldCheck className="h-3 w-3" />
                    البصمة موثّقة — النص سليم
                  </span>
                )}
                {detail.signedAt && (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-white/40">
                    <Clock className="h-3 w-3" />
                    وُقّع في {new Date(detail.signedAt).toLocaleString("ar-DZ")}
                  </span>
                )}
              </div>

              {/* الأطراف — مع تفاصيل التوقيع الحقيقي */}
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
                    {p.signed ? (
                      <div className="mt-2 space-y-0.5 border-t border-white/5 pt-2 text-[9px] font-black text-emerald-300/90">
                        <p className="flex items-center gap-1">
                          <PenLine className="h-3 w-3" />
                          توقيع حقيقي — إلكتروني مسجّل
                        </p>
                        {signature && p.role === "renter" && (
                          <>
                            <p className="flex items-center gap-1 text-white/40">
                              <Clock className="h-3 w-3" />
                              {new Date(signature.signedAt).toLocaleString("ar-DZ")}
                            </p>
                            <p dir="ltr" className="flex items-center gap-1 font-mono text-white/40">
                              <Globe className="h-3 w-3" />
                              IP: {signature.ip}
                            </p>
                          </>
                        )}
                        {signature?.drawnSignature && p.role === "renter" && (
                          <div className="mt-2 rounded-xl bg-white p-2">
                            <img
                              src={signature.drawnSignature}
                              alt={
                                signature.signatureType === "typed"
                                  ? `توقيع ${signature.typedName ?? "المستأجر"} الحقيقي المكتوب`
                                  : "رسم توقيع المستأجر باليد"
                              }
                              className="mx-auto h-14 w-full object-contain"
                            />
                            <p className="pt-1 text-center text-[8px] font-black text-slate-500">
                              {signature.signatureType === "typed"
                                ? `توقيع حقيقي مكتوب (${signature.typedName ?? ""}) — يُطبع في وثيقة الإبرام`
                                : "رسم توقيعك باليد — يُطبع في وثيقة إبرام العقد"}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="mt-1 text-[9px] font-black text-white/30">لم يوقّع بعد</p>
                    )}
                  </div>
                ))}
              </div>

              {/* البنود منظمة (9 بنود) */}
              {termSections.length > 0 && (
                <div className="space-y-3">
                  {termSections.map((section, i) => {
                    const lines = section.split("\n");
                    const title = lines[0];
                    const body = lines.slice(1).join("\n").trim();
                    return (
                      <div key={i} className="rounded-2xl border border-white/10 bg-sovereign-black/40 p-4">
                        <h4 className="mb-1.5 inline-block rounded-full bg-white/10 px-3 py-0.5 text-[11px] font-black text-sovereign-gold">
                          {title}
                        </h4>
                        {body && (
                          <p className="whitespace-pre-line text-[11px] font-bold leading-relaxed text-white/65">
                            {body}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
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

              {/* الخط الزمني — من القديم */}
              <ContractTimeline contract={detail} />
            </div>

            {/* الإجراءات: توقيع (مسودة) + إبرام/طباعة دائماً */}
            <div className="flex flex-wrap gap-3 border-t border-white/5 p-5">
              {detail.status === "draft" && (
                <SovereignButton
                  variant="primary"
                  size="md"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => setSigningPad(true)}
                >
                  <PenLine className="h-4 w-4" />
                  إبرام العقد — رسم باليد أو توقيع حقيقي مكتوب
                </SovereignButton>
              )}
              <SovereignButton
                variant="secondary"
                size="md"
                onClick={() => setPrinting(true)}
              >
                <Printer className="h-4 w-4" />
                {detail.status === "draft" ? "طباعة المسودة" : "إبرام العقد — طباعة الوثيقة"}
              </SovereignButton>
              {detail.status === "draft" && (
                <p className="w-full text-center text-[10px] leading-relaxed text-white/35">
                  الطريقتان معًا: ترسم توقيعك باليد أو تكتب اسمك توقيعًا حقيقيًا في مكان مخصّص؛ يُسجّل معه التوثيق الإلكتروني (IP + التاريخ) وفق القانون 18-05، وتُطبع وثيقة الإبرام بتوقيعك
                </p>
              )}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* ═══ وثيقة إبرام العقد للطباعة ═══ */}
      {detail && signingPad && (
        <SignaturePad
          contractId={detail.id}
          busy={busy}
          error={actionError}
          onCancel={() => setSigningPad(false)}
          onConfirm={(result) => {
            void sign(detail.id, result).then((ok) => {
              if (ok === true) setSigningPad(false);
            });
          }}
        />
      )}

      {detail && printing && (
        <ContractPrint contract={detail} onClose={() => setPrinting(false)} />
      )}
    </section>
  );
}
