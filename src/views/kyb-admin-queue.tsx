"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  FileCheck2,
  Hourglass,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════════
// KybAdminQueue — طابور مراجعة توثيق الكيانات التجارية (نمط
// Ballerine): كل طلب معروض بالوثائق الكاملة + درجات VLM، والقرار
// البشري (قبول/رفض بسبب إلزامي) عبر /api/admin/kyb/[id]/decision.
// مخصّص للأدمن/الطاقم — القرار النهائي للأدمن فقط (403 للطاقم).
// ═══════════════════════════════════════════════════════════════

interface QueueDoc {
  kind: string;
  label: string;
  score: number;
  verdict: string;
  findings: string[];
  dataUrl: string | null;
}

interface QueueItem {
  id: string;
  status: string;
  organizationType: string;
  legalName: string;
  rcNumber: string;
  nifNumber: string;
  city: string | null;
  aiScore: number;
  decisionNote: string | null;
  decidedAt: string | null;
  submittedAt: string;
  vendor: {
    id: string;
    nameAr: string;
    city: string | null;
    kybStatus: string;
    isVerified: boolean;
  };
  user: { email: string; username: string | null; firstName: string | null };
  docs: QueueDoc[];
}

const STATUS_AR: Record<string, { label: string; tone: string }> = {
  pending: { label: "بانتظار القرار", tone: "text-amber-400" },
  admin_review: { label: "قيد المراجعة", tone: "text-amber-400" },
  verified: { label: "موثّق", tone: "text-green-400" },
  rejected: { label: "مرفوض", tone: "text-red-400" },
  ai_rejected: { label: "مرفوض آلياً", tone: "text-red-400" },
};

const VERDICT_TONE: Record<string, string> = {
  pass: "border-green-500/30 bg-green-500/10 text-green-300",
  fail: "border-red-500/30 bg-red-500/10 text-red-300",
  review: "border-white/15 bg-white/5 text-white/50",
};

export function KybAdminQueue({ refreshKey }: { refreshKey: number }) {
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const [previewDoc, setPreviewDoc] = useState<QueueDoc | null>(null);

  const load = useCallback(() => {
    fetch("/api/admin/kyb")
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) {
          setItems(null);
          return;
        }
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setItems(json.submissions ?? []);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل طابور توثيق الكيانات — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const decide = async (
    item: QueueItem,
    action: "approve" | "reject"
  ) => {
    const note = (rejectNotes[item.id] ?? "").trim();
    if (action === "reject" && !note) {
      setError("سبب الرفض إلزامي — اكتب ملاحظة واضحة للبائع");
      return;
    }
    setBusyId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/kyb/${item.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error ?? "تعذّر تسجيل القرار");
        return;
      }
      setNotice(
        action === "approve"
          ? `تم توثيق «${item.vendor.nameAr}» — بوابة السحب مفعّلة للمتجر`
          : `رُفض طلب «${item.vendor.nameAr}» — البائع أُبلغ بالسبب`
      );
      load();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <Skeleton className="h-48 w-full rounded-[32px]" />;
  }
  // ليس أدمن/طاقم — تخطٍّ صامت
  if (items === null && !error) return null;

  const queue = (items ?? []).filter(
    (i) => i.status === "pending" || i.status === "admin_review"
  );
  const decided = (items ?? []).filter(
    (i) => i.status !== "pending" && i.status !== "admin_review"
  );

  return (
    <div className="space-y-4" aria-label="طابور توثيق الكيانات التجارية">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <Building2 className="h-4 w-4 text-sovereign-gold" />
          توثيق الكيانات التجارية (KYB)
          <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
            {queue.length} بانتظار القرار
          </span>
        </h3>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث طابور KYB">
          <RefreshCw className="h-4 w-4" />
        </SovereignButton>
      </div>

      {error && (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-xs font-bold text-red-300"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10 p-3 text-[11px] font-bold text-sovereign-gold"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          {notice}
        </p>
      )}

      {queue.length === 0 && (
        <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
          لا طلبات توثيق كيانات بانتظار القرار.
        </p>
      )}

      <ul className="space-y-3" role="list">
        {queue.map((item) => (
          <li
            key={item.id}
            className="rounded-[24px] border border-white/10 bg-white/[0.03] p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-black text-white">
                  {item.vendor.nameAr}
                  <span className="me-2 text-[11px] font-bold text-white/40">
                    {item.organizationType === "organization" ? "· منظمة" : "· فرد"}
                  </span>
                </p>
                <p className="text-[11px] font-bold text-white/40">
                  {item.user.email} · {item.city ?? "—"}
                </p>
                <p className="text-[11px] font-bold text-white/40">
                  RC: <span className="text-sovereign-gold">{item.rcNumber}</span> · NIF:{" "}
                  <span className="text-sovereign-gold">{item.nifNumber}</span> · درجة
                  الفحص الذكي: {item.aiScore}
                </p>
              </div>
              <span
                className={cn(
                  "flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black",
                  STATUS_AR[item.status]?.tone ?? "text-white/50"
                )}
              >
                <Hourglass className="h-3 w-3" />
                {STATUS_AR[item.status]?.label ?? item.status}
              </span>
            </div>

            {/* الوثائق — درجات VLM + معاينة كاملة للمراجع */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {item.docs.map((d) => (
                <button
                  key={d.kind}
                  type="button"
                  onClick={() => setPreviewDoc(d)}
                  className={cn(
                    "flex items-center gap-1 rounded-full border px-3 py-1 text-[10px] font-bold transition hover:opacity-80",
                    VERDICT_TONE[d.verdict] ?? VERDICT_TONE.review
                  )}
                  aria-label={`معاينة ${d.label}`}
                  title={d.findings.join(" · ")}
                >
                  <FileCheck2 className="h-3 w-3" />
                  {d.label} · {d.score}
                </button>
              ))}
            </div>

            {item.docs.some((d) => d.findings.length > 0) && (
              <ul className="mt-2 space-y-1">
                {item.docs
                  .flatMap((d) => d.findings.slice(0, 2))
                  .slice(0, 3)
                  .map((f, i) => (
                    <li key={i} className="text-[10px] font-bold text-white/40">
                      — {f}
                    </li>
                  ))}
              </ul>
            )}

            {/* القرار — للأدمن فقط (الطاقم يراجع دون قرار) */}
            <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-white/5 pt-3">
              <div className="min-w-0 flex-1 space-y-1">
                <Label className="text-[10px] font-black text-white/45">
                  ملاحظة الرفض (إلزامية عند الرفض — تصل البائع)
                </Label>
                <Input
                  value={rejectNotes[item.id] ?? ""}
                  onChange={(e) =>
                    setRejectNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  maxLength={500}
                  aria-label="ملاحظة قرار توثيق الكيان"
                  placeholder="مثال: مستخرج السجل منتهي الصلاحية — أعد الرفع بنسخة حديثة"
                  className="h-10 rounded-2xl border-white/10 bg-white/5 text-xs text-white placeholder:text-white/25"
                />
              </div>
              <div className="flex gap-2">
                <SovereignButton
                  variant="primary"
                  size="sm"
                  disabled={busyId === item.id}
                  onClick={() => decide(item, "approve")}
                >
                  {busyId === item.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  قبول التوثيق
                </SovereignButton>
                <SovereignButton
                  variant="ghost"
                  size="sm"
                  disabled={busyId === item.id}
                  onClick={() => decide(item, "reject")}
                >
                  <XCircle className="h-4 w-4" />
                  رفض
                </SovereignButton>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {/* القرارات السابقة — سجل مختصر */}
      {decided.length > 0 && (
        <div className="max-h-40 space-y-2 overflow-y-auto rounded-[24px] border border-white/10 bg-white/[0.03] p-3">
          {decided.map((d) => (
            <p key={d.id} className="text-[10px] font-bold text-white/40">
              <span
                className={cn(
                  "font-black",
                  d.status === "verified" ? "text-green-400" : "text-red-400"
                )}
              >
                {d.status === "verified" ? "موثّق" : "مرفوض"}
              </span>{" "}
              · {d.vendor.nameAr} · RC {d.rcNumber}
              {d.decisionNote ? ` · ${d.decisionNote}` : ""}
            </p>
          ))}
        </div>
      )}

      {/* نافذة معاينة الوثيقة الكاملة */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`معاينة ${previewDoc.label}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-auto rounded-[24px] border border-white/15 bg-[#0d0d10] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-black text-white">{previewDoc.label}</p>
              <SovereignButton
                variant="ghost"
                size="sm"
                onClick={() => setPreviewDoc(null)}
              >
                إغلاق
              </SovereignButton>
            </div>
            {previewDoc.dataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewDoc.dataUrl}
                alt={`وثيقة ${previewDoc.label}`}
                className="w-full rounded-2xl border border-white/10 object-contain"
              />
            ) : (
              <p className="p-8 text-center text-xs font-bold text-white/40">
                تعذّر عرض الوثيقة
              </p>
            )}
            {previewDoc.findings.length > 0 && (
              <ul className="mt-3 space-y-1">
                {previewDoc.findings.map((f, i) => (
                  <li key={i} className="text-[10px] font-bold text-white/50">
                    — {f}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
