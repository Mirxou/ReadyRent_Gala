"use client";

import React, { useMemo, useState } from "react";
import { Printer, X, ShieldCheck, FileText, Award } from "lucide-react";
import { formatDZD } from "@/lib/payments/dzd";
import type { ContractDetail, ContractSignatureData } from "../types";

/**
 * وثيقة «إبرام العقد» القابلة للطباعة — استعادة ميزة القديم:
 * عقد الحجز يُطبع كوثيقة رسمية كاملة (أطراف + توقيع حقيقي + بنود + بصمة).
 * الطباعة عبر window.print() مع قواعد @media print في globals.css.
 *
 * إضافة «شهادة الإتمام» (13-GLOBAL-APPS §9 بند 3 — درس DocuSign):
 * وضع طباعة ثانٍ مستقل يلخّص سجل التدقيق: بصمة SHA-256، IP، زمن
 * التوقيعين، نوع التوقيع، وصورة PNG — وثيقة قائمة بذاتها تُطبع
 * جوار العقد وتُستعمل إثباتاً عند التسليم/النزاع.
 */

function parseSignature(raw: string | null): ContractSignatureData | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ContractSignatureData;
  } catch {
    return null;
  }
}

const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("ar-DZ", { year: "numeric", month: "long", day: "numeric" }) : "—";

const fmtDateTime = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("ar-DZ") : "—";

const DZD = formatDZD; // المصدر الوحيد: lib/payments/dzd.ts (كانت هنا «د.ج» بفارق عن «دج» الباقية)

interface ContractPrintProps {
  contract: ContractDetail;
  onClose: () => void;
}

export function ContractPrint({ contract, onClose }: ContractPrintProps) {
  const [mode, setMode] = useState<"contract" | "certificate">("contract");
  const signature = useMemo(() => parseSignature(contract.renterSignature), [contract.renterSignature]);
  // العقد مُبرم إذا وُجد توقيع حقيقي أو الحالة موقّعة/مكتملة (بيانات التوقيع القديمة قد تكون ناقصة)
  const isConcluded = Boolean(signature) || contract.status === "signed" || contract.status === "finalized";

  const sections = useMemo(() => {
    if (!contract.terms) return [];
    return contract.terms
      .split("\n\n---\n\n")
      .map((s) => s.trim())
      .filter(Boolean);
  }, [contract.terms]);

  const renter = contract.parties.find((p) => p.role === "renter");
  const vendor = contract.parties.find((p) => p.role === "vendor");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="وثيقة إبرام العقد"
      className="print-overlay no-print-scrollbar fixed inset-0 z-[60] overflow-y-auto bg-sovereign-black/90 p-4 pt-site-header backdrop-blur-sm sm:p-8 sm:pt-site-header"
    >
      {/* شريط التحكم — لا يُطبع */}
      <div className="no-print mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-white/70">
          <FileText className="h-4 w-4 text-sovereign-gold" />
          <p className="text-sm font-black">
            {mode === "contract"
              ? "معاينة وثيقة إبرام العقد"
              : "شهادة الإتمام — سجل التدقيق المستقل"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* مبدّل الوضع — عقد ⇄ شهادة (درس DocuSign) */}
          <div
            role="tablist"
            aria-label="وضع الوثيقة"
            className="flex overflow-hidden rounded-full border border-white/15"
          >
            <button
              role="tab"
              aria-selected={mode === "contract"}
              onClick={() => setMode("contract")}
              className={"h-10 px-4 text-[10px] font-black transition " + (mode === "contract" ? "bg-white/15 text-white" : "text-white/50 hover:text-white/80")}
            >
              <FileText className="ms-1 inline h-3.5 w-3.5" />
              العقد
            </button>
            <button
              role="tab"
              aria-selected={mode === "certificate"}
              onClick={() => setMode("certificate")}
              className={"h-10 px-4 text-[10px] font-black transition " + (mode === "certificate" ? "bg-white/15 text-white" : "text-white/50 hover:text-white/80")}
            >
              <Award className="ms-1 inline h-3.5 w-3.5" />
              شهادة الإتمام
            </button>
          </div>
          <button
            onClick={() => window.print()}
            className="flex h-12 items-center gap-2 rounded-full bg-sovereign-gold px-6 text-xs font-black uppercase tracking-[0.2em] text-sovereign-black transition hover:bg-sovereign-gold-light"
          >
            <Printer className="h-4 w-4" />
            {mode === "contract" ? "طباعة العقد" : "طباعة الشهادة"}
          </button>
          <button
            onClick={onClose}
            aria-label="إغلاق الوثيقة"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 text-white/60 transition hover:border-white/40 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* ═══════════ الوثيقة الرسمية (تُطبع وحدها) ═══════════ */}
      {mode === "certificate" ? (
        <CompletionCertificate
          contract={contract}
          signature={signature}
          renterName={renter?.name ?? "—"}
          vendorName={vendor?.name ?? "STANDARD"}
        />
      ) : (
      <div
        dir="rtl"
        className="print-root mx-auto max-w-3xl bg-white text-slate-900 shadow-2xl"
        style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}
      >
        {/* ترويسة الوثيقة */}
        <header className="border-b-4 border-double border-amber-600 px-10 pb-6 pt-10 text-center">
          <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.3em] text-slate-400" dir="ltr">
            STANDARD — Digital Assets Platform
          </p>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            عقد إيجار رقمي
          </h1>
          <p className="mt-2 text-sm font-bold text-amber-700">
            وثيقة إبرام العقد — نافذة وفق القانون الجزائري 18-05
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-1 text-[11px] font-bold text-slate-500">
            <span>رقم العقد: <span dir="ltr" className="font-mono">{contract.id}</span></span>
            <span>رقم الحجز: <span dir="ltr" className="font-mono">{contract.bookingId}</span></span>
            <span>الحالة: {
              contract.status === "draft" ? "مسودة (لم تُوقّع بعد)" :
              contract.status === "signed" ? "موقّع إلكترونياً" :
              contract.status === "finalized" ? "مُبرم ومكتمل" : "منتهي"
            }</span>
          </div>
        </header>

        {/* بيانات الحجز */}
        <section className="grid grid-cols-1 gap-px border-b border-slate-200 bg-slate-200 sm:grid-cols-2">
          {[
            { k: "المنتج المؤجَّر", v: contract.booking.productName ?? "—" },
            { k: "تاريخ بداية الإيجار", v: fmtDate(contract.booking.startDate) },
            { k: "تاريخ نهاية الإيجار", v: fmtDate(contract.booking.endDate) },
            { k: "إجمالي قيمة الإيجار", v: DZD(contract.booking.totalPrice) },
          ].map((row) => (
            <div key={row.k} className="bg-white px-10 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{row.k}</p>
              <p className="text-sm font-black text-slate-800">{row.v}</p>
            </div>
          ))}
        </section>

        {/* الأطراف والتوقيع الحقيقي */}
        <section className="px-10 py-8">
          <h2 className="mb-4 border-r-4 border-amber-600 pe-3 text-base font-black text-slate-900">
            أطراف العقد والتوقيع الإلكتروني
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* المستأجر */}
            <div className="rounded-lg border-2 border-slate-300 p-5">
              <p className="mb-2 text-xs font-bold text-slate-500">المستأجر (الطرف الأول)</p>
              <p className="text-lg font-black text-slate-900">{renter?.name ?? "—"}</p>
              <p dir="ltr" className="text-xs text-slate-500">{renter?.email ?? "—"}</p>
              <div className="mt-3 border-t border-dashed border-slate-300 pt-3">
                {signature ? (
                  <div className="space-y-1 text-[11px] text-slate-600">
                <p className="flex items-center gap-1 font-bold text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {signature?.signatureType === "typed"
                        ? `موقّع حقيقةً بالكتابة (${signature.typedName ?? ""}) — توثيق إلكتروني مسجّل على الخادم`
                        : "موقّع إلكترونياً — توقيع حقيقي مسجّل على الخادم"}
                    </p>
                    <p>زمن التوقيع: {fmtDateTime(signature.signedAt)}</p>
                    <p dir="ltr" className="font-mono">IP: {signature.ip}</p>
                    <p dir="ltr" className="text-[10px] text-slate-400">
                      الموقِّع: {signature.signerEmail}
                    </p>
                    {signature?.drawnSignature && (
                      <div className="mt-3">
                        <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                          {signature.signatureType === "typed"
                            ? `توقيع المستأجر الحقيقي المكتوب (${signature.typedName ?? ""}):`
                            : "توقيع المستأجر — رسم يدوي على الشاشة:"}
                        </p>
                        <div className="flex items-center justify-center rounded-lg border-2 border-dashed border-slate-400 bg-white px-4 py-2">
                          <img
                            src={signature.drawnSignature ?? undefined}
                            alt={
                              signature.signatureType === "typed"
                                ? `التوقيع الحقيقي المكتوب للمستأجر ${signature.typedName ?? ""}`
                                : "التوقيع اليدوي المرسوم للمستأجر"
                            }
                            className="h-20 object-contain"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : contract.status === "signed" || contract.status === "finalized" ? (
                  <div className="space-y-1 text-[11px] text-slate-600">
                    <p className="flex items-center gap-1 font-bold text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      موقّع إلكترونياً (بيانات التوقيع الأصلية مرفوعة عند الإنشاء)
                    </p>
                    <p>زمن التوقيع المسجّل: {fmtDateTime(contract.signedAt)}</p>
                  </div>
                ) : (
                  <p className="text-[11px] italic text-slate-400">لم يوقّع بعد — مسودة</p>
                )}
              </div>
            </div>
            {/* المؤجر */}
            <div className="rounded-lg border-2 border-slate-300 p-5">
              <p className="mb-2 text-xs font-bold text-slate-500">المؤجر (الطرف الثاني)</p>
              <p className="text-lg font-black text-slate-900">{vendor?.name ?? "STANDARD"}</p>
              <p dir="ltr" className="text-xs text-slate-500">{vendor?.email ?? "—"}</p>
              <div className="mt-3 border-t border-dashed border-slate-300 pt-3">
                <p className="text-[11px] text-slate-600">
                  المؤجر يُعتبر موافقاً على البنود بنشره للمنتج على المنصة وتفعيل الضمان.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* البنود */}
        <section className="border-t border-slate-200 px-10 py-8">
          <h2 className="mb-5 border-r-4 border-amber-600 pe-3 text-base font-black text-slate-900">
            بنود العقد
          </h2>
          <div className="space-y-5">
            {sections.map((section, i) => {
              const lines = section.split("\n");
              const title = lines[0];
              const body = lines.slice(1).join("\n").trim();
              return (
                <div key={i} className="break-inside-avoid">
                  <h3 className="mb-1.5 inline-block bg-slate-900 px-2 py-0.5 text-xs font-black text-white">
                    {title}
                  </h3>
                  {body && (
                    <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-slate-700">
                      {body}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* ختم إبرام العقد + البصمة */}
        <footer className="border-t-4 border-double border-slate-800 px-10 pb-10 pt-6">
          <div className="flex flex-col items-center gap-4">
            {isConcluded ? (
              <div className="rotate-[-2deg] rounded-xl border-4 border-emerald-700/70 px-8 py-4 text-center">
                <p className="text-lg font-black tracking-wide text-emerald-800">إبرام العقد ✓</p>
                <p className="mt-1 text-[10px] font-bold text-emerald-700">
                  تم التوقيع الإلكتروني بحضور رقمي موثّق — {fmtDateTime(signature?.signedAt ?? contract.signedAt)}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border-4 border-dashed border-amber-600 px-8 py-4 text-center">
                <p className="text-lg font-black tracking-wide text-amber-700">مسودة — بانتظار إبرام العقد</p>
                <p className="mt-1 text-[10px] font-bold text-amber-600">
                  تُطبع هذه الوثيقة كمسودة؛ تُبرم بعد التوقيع الإلكتروني للمستأجر
                </p>
              </div>
            )}

            {contract.contractHash && (
              <div className="w-full text-center">
                <p className="text-[10px] font-bold text-slate-400">بصمة سلامة الوثيقة (SHA-256) — أي تعديل يبطل العقد:</p>
                <p dir="ltr" className="mt-1 break-all font-mono text-[9px] leading-relaxed text-slate-600">
                  {contract.contractHash}
                </p>
              </div>
            )}

            <p className="text-center text-[10px] leading-relaxed text-slate-400">
              هذه الوثيقة مُولّدة إلكترونياً من منصة STANDARD وتخوض للقانون الجزائري رقم 18-05
              المتعلق بالتجارة الإلكترونية. التوقيع الإلكتروني المُسجّل (مع عنوان IP وزمن التوقيع)
              يُعتبر توقيعاً معتمداً لهذه الوثيقة.
            </p>
            <p className="text-center font-mono text-[9px] uppercase tracking-widest text-slate-300" dir="ltr">
              Generated {new Date().toISOString().slice(0, 10)} · STANDARD Contracts
            </p>
          </div>
        </footer>
      </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
 * شهادة الإتمام — وثيقة تدقيق مستقلة (درس DocuSign «Certificate of
 * Completion»): تلخّص بصمة السلامة SHA-256، زمن التوقيع، عنوان IP
 * الموقِّع، نوع التوقيع (مكتوب/مرسوم)، وصورة التوقيع — تُطبع وحدها
 * وتُرفق بالعقد كإثبات تسليم/نزاع.
 * ═══════════════════════════════════════════════════════════════ */
function CompletionCertificate({
  contract,
  signature,
  renterName,
  vendorName,
}: {
  contract: ContractDetail;
  signature: ContractSignatureData | null;
  renterName: string;
  vendorName: string;
}) {
  const concluded =
    Boolean(signature) ||
    contract.status === "signed" ||
    contract.status === "finalized";

  const auditRows: { k: string; v: React.ReactNode; ltr?: boolean }[] = [
    {
      k: "رقم العقد",
      v: contract.id,
      ltr: true,
    },
    {
      k: "رقم الحجز المرتبط",
      v: contract.bookingId,
      ltr: true,
    },
    {
      k: "المستأجر (الطرف الأول)",
      v: renterName,
    },
    {
      k: "المؤجر (الطرف الثاني)",
      v: vendorName,
    },
    {
      k: "حالة العقد",
      v:
        contract.status === "finalized"
          ? "مُبرم ومكتمل"
          : contract.status === "signed"
            ? "موقّع إلكترونياً"
            : "مسودة — لم تُبرم بعد",
    },
    {
      k: "زمن التوقيع",
      v: fmtDateTime(signature?.signedAt ?? contract.signedAt),
    },
    {
      k: "نوع التوقيع",
      v: signature
        ? signature.signatureType === "typed"
          ? `توقيع حقيقي مكتوب (${signature.typedName ?? ""})`
          : "رسم يدوي على الشاشة"
        : "— (مسودة)",
    },
    {
      k: "عنوان IP للموقِّع",
      v: signature?.ip ?? "—",
      ltr: true,
    },
    {
      k: "الموقِّع المسجّل",
      v: signature?.signerEmail ?? "—",
      ltr: true,
    },
  ];

  return (
    <div
      dir="rtl"
      className="print-root mx-auto max-w-3xl bg-white text-slate-900 shadow-2xl"
      style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}
    >
      {/* ترويسة الشهادة */}
      <header className="border-b-4 border-double border-amber-600 px-10 pb-6 pt-10 text-center">
        <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.3em] text-slate-400" dir="ltr">
          STANDARD — Contract Completion Certificate
        </p>
        <h1 className="text-3xl font-black tracking-tight text-slate-900">
          شهادة إتمام عقد رقمي
        </h1>
        <p className="mt-2 text-sm font-bold text-amber-700">
          سجل تدقيق مستقل ملخّص لإبرام العقد — وفق القانون الجزائري 18-05
        </p>
      </header>

      {/* جدول التدقيق */}
      <section className="px-10 py-8">
        <h2 className="mb-4 border-r-4 border-amber-600 pe-3 text-base font-black text-slate-900">
          سجل التدقيق
        </h2>
        <div className="overflow-hidden rounded-lg border-2 border-slate-300">
          {auditRows.map((row, i) => (
            <div
              key={row.k}
              className={
                "grid grid-cols-[40%_60%] " +
                (i % 2 === 0 ? "bg-slate-50" : "bg-white")
              }
            >
              <p className="border-l border-slate-200 px-4 py-2.5 text-[11px] font-bold text-slate-500">
                {row.k}
              </p>
              <p
                dir={row.ltr ? "ltr" : "rtl"}
                className={
                  "px-4 py-2.5 text-[12px] font-black text-slate-800 " +
                  (row.ltr ? "text-left font-mono text-[11px]" : "")
                }
              >
                {row.v}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* صورة التوقيع */}
      {signature?.drawnSignature && (
        <section className="border-t border-slate-200 px-10 py-6 text-center">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">
            {signature.signatureType === "typed"
              ? "التوقيع الحقيقي المكتوب للمستأجر"
              : "التوقيع اليدوي المرسوم للمستأجر"}
          </p>
          <div className="mx-auto inline-flex items-center justify-center rounded-lg border-2 border-dashed border-slate-400 bg-white px-8 py-3">
            <img
              src={signature.drawnSignature}
              alt="صورة التوقيع المعتمد في الشهادة"
              className="h-24 object-contain"
            />
          </div>
        </section>
      )}

      {/* الختم + البصمة */}
      <footer className="border-t-4 border-double border-slate-800 px-10 pb-10 pt-6">
        <div className="flex flex-col items-center gap-4">
          {concluded ? (
            <div className="rotate-[-2deg] rounded-xl border-4 border-emerald-700/70 px-8 py-4 text-center">
              <p className="text-lg font-black tracking-wide text-emerald-800">
                شهادة صادرة ✓
              </p>
              <p className="mt-1 text-[10px] font-bold text-emerald-700">
                وثيقة مكتملة التوقيع — {fmtDateTime(signature?.signedAt ?? contract.signedAt)}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border-4 border-dashed border-amber-600 px-8 py-4 text-center">
              <p className="text-lg font-black tracking-wide text-amber-700">
                مسودة — الشهادة تُصدر بعد إبرام العقد
              </p>
            </div>
          )}

          {contract.contractHash && (
            <div className="w-full text-center">
              <p className="text-[10px] font-bold text-slate-400">
                بصمة سلامة الوثيقة الأصلية (SHA-256) — مطابقتها تُثبت صحة العقد:
              </p>
              <p dir="ltr" className="mt-1 break-all font-mono text-[9px] leading-relaxed text-slate-600">
                {contract.contractHash}
              </p>
            </div>
          )}

          <p className="text-center text-[10px] leading-relaxed text-slate-400">
            هذه الشهادة مُولّدة إلكترونياً من منصة STANDARD وتلخّص سجل التدقيق
            الكامل لإبرام العقد المرتبط (زمن التوقيع، عنوان IP، نوع التوقيع، البصمة).
            تُطبع كوثيقة مستقلة جوار العقد وتصلح إثباتاً عند التسليم أو النزاع.
          </p>
          <p className="text-center font-mono text-[9px] uppercase tracking-widest text-slate-300" dir="ltr">
            Certificate generated {new Date().toISOString().slice(0, 10)} · STANDARD Audit
          </p>
        </div>
      </footer>
    </div>
  );
}
