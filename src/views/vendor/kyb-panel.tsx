"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  FileCheck2,
  FilePlus2,
  Landmark,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  AlertCircle,
  BadgeCheck,
  Hourglass,
  XCircle,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { cn } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════════
// KybPanel — توثيق الكيان التجاري (KYB) لواجهة البائع.
// المسار الخلفي: /api/vendors/kyb (GET/POST/DELETE) — 15-KYC-KYB.
// مجال الرفع: صور فقط (JPG/PNG/WebP/GIF) ≤5 ميجابايت، حتى 4 وثائق،
// SVG/PDF محجوبان (SVG خطر XSS مخزّن، PDF غير قابل للفحص بالرؤية).
// التحيين: زر سحب الطلب الجاري (DELETE) يفتح إعادة التقديم فورًا.
// ═══════════════════════════════════════════════════════════════

const MAX_DOC_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"];

type DocKind = "rc_doc" | "nif_doc" | "address_proof" | "rep_id";

const DOC_KINDS: {
  kind: DocKind;
  label: string;
  hint: string;
  required: boolean;
}[] = [
  {
    kind: "rc_doc",
    label: "مستخرج السجل التجاري",
    hint: "مستخرج CNRC حديث — الوثيقة الجوهرية، إلزامية",
    required: true,
  },
  {
    kind: "nif_doc",
    label: "بطاقة التعريف الجبائي",
    hint: "شهادة NIF من DGI — اختيارية",
    required: false,
  },
  {
    kind: "address_proof",
    label: "إثبات عنوان المقر",
    hint: "فاتورة أو عقد كراء المقر — اختيارية",
    required: false,
  },
  {
    kind: "rep_id",
    label: "هوية الممثل القانوني",
    hint: "CIN المالك/الممثل (UBO) — اختيارية",
    required: false,
  },
];

const STATUS_META: Record<
  string,
  { label: string; icon: React.ElementType; tone: string }
> = {
  none: { label: "غير مقدَّم", icon: Lock, tone: "text-white/40" },
  pending: {
    label: "قيد المراجعة",
    icon: Hourglass,
    tone: "text-amber-400",
  },
  admin_review: {
    label: "قيد المراجعة الإشرافية",
    icon: Hourglass,
    tone: "text-amber-400",
  },
  verified: {
    label: "كيان موثّق",
    icon: BadgeCheck,
    tone: "text-green-400",
  },
  rejected: { label: "مرفوض", icon: XCircle, tone: "text-red-400" },
  ai_rejected: {
    label: "مرفوض آلياً (جودة الوثائق)",
    icon: XCircle,
    tone: "text-red-400",
  },
};

interface KybDoc {
  kind: string;
  label: string;
  score: number;
  verdict: string;
  findings: string[];
}

interface KybSubmission {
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
  docs: KybDoc[];
}

interface KybState {
  vendor: {
    id: string;
    nameAr: string;
    isVerified: boolean;
    kybStatus: string;
    organizationType: string | null;
  };
  submission: KybSubmission | null;
}

/** حمولة وثيقة محلية قبل الإرسال */
interface PickedDoc {
  kind: DocKind;
  dataUrl: string;
  fileName: string;
}

/** بطاقة مجال الرفع — القواعد المعيارية المعروضة للبائع قبل التقديم */
function UploadScopeCard() {
  const rules = [
    "الصيغ المقبولة: JPG / PNG / WebP / GIF (صور فقط — SVG و PDF محجوبان)",
    "الحد الأقصى: 5 ميجابايت للوثيقة الواحدة",
    "حتى 4 وثائق لكل طلب — مستخرج السجل التجاري إلزامي",
    "الفحص الذكي (رؤية حاسوبية) يقيّم جودة الصورة فقط — لا يقرأ أرقامك",
    "مطابقة RC/NIF الحقيقية تتم بمراجعة إشرافية بشرية (CNRC/DGI بلا API عام)",
    "التحيين متاح: اسحب الطلب الجاري وأعد التقديم بوثائق محسّنة في أي وقت",
  ];
  return (
    <div
      className="rounded-2xl border border-sovereign-gold/25 bg-sovereign-gold/[0.06] p-4"
      aria-label="مجال رفع الوثائق"
    >
      <div className="flex items-center gap-2">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-sovereign-gold" />
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-sovereign-gold">
          مجال رفع الوثائق الإثباثية
        </p>
      </div>
      <ul className="mt-2 space-y-1.5">
        {rules.map((r, i) => (
          <li
            key={i}
            className="flex items-start gap-2 text-[11px] leading-relaxed text-white/70"
          >
            <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-sovereign-gold/70" />
            {r}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function KybPanel({ refreshKey }: { refreshKey: number }) {
  const [state, setState] = useState<KybState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // نموذج التقديم
  const [orgType, setOrgType] = useState("individual");
  const [legalName, setLegalName] = useState("");
  const [rcNumber, setRcNumber] = useState("");
  const [nifNumber, setNifNumber] = useState("");
  const [city, setCity] = useState("");
  const [picked, setPicked] = useState<PickedDoc[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingKind, setPendingKind] = useState<DocKind>("rc_doc");

  const load = useCallback(() => {
    fetch("/api/vendors/kyb")
      .then(async (res) => {
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          setState(null);
          return;
        }
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setState(json as KybState);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل حالة توثيق الكيان — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const sub = state?.submission ?? null;
  // النموذج مقفل أثناء طلب جارٍ غير مرفوض — أو أن المتجر موثّق بالفعل
  const formLocked =
    (!!sub && sub.status !== "rejected" && sub.status !== "ai_rejected") ||
    state?.vendor.kybStatus === "verified";

  // اختيار صورة وثيقة — فحص الصيغة والحجم محلياً قبل القبول
  const onPickDoc = (kind: DocKind) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setSubmitError(null);
    const file = e.target.files?.[0] ?? null;
    e.target.value = ""; // السماح بإعادة اختيار الملف نفسه
    if (!file) return;
    if (!ALLOWED_MIME.includes(file.type)) {
      setSubmitError("صيغة غير مدعومة — استخدم JPG أو PNG أو WebP أو GIF");
      return;
    }
    if (file.size > MAX_DOC_BYTES) {
      setSubmitError("حجم الوثيقة يتجاوز 5 ميجابايت — اختر صورة أصغر");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setPicked((prev) => {
        const rest = prev.filter((d) => d.kind !== kind);
        if (rest.length >= 4) {
          setSubmitError("الحد الأقصى 4 وثائق لكل طلب");
          return prev;
        }
        return [...rest, { kind, dataUrl, fileName: file.name }];
      });
    };
    reader.onerror = () => setSubmitError("تعذّرت قراءة الملف — حاول مجدداً");
    reader.readAsDataURL(file);
  };

  const removePicked = (kind: DocKind) =>
    setPicked((prev) => prev.filter((d) => d.kind !== kind));

  const submitKyb = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitError(null);
    if (!picked.length) {
      setSubmitError("ارفع مستخرج السجل التجاري (إلزامي) ووثيقة داعمة واحدة على الأقل");
      return;
    }
    if (!DOC_KINDS.some((k) => k.kind === "rc_doc" && picked.some((p) => p.kind === "rc_doc"))) {
      setSubmitError("مستخرج السجل التجاري (rc_doc) إلزامي في كل طلب");
      return;
    }
    const nifClean = nifNumber.replace(/[\s-]/g, "");
    if (nifClean && !/^\d{15}$/.test(nifClean)) {
      setSubmitError("رقم التعريف الجبائي (NIF) يجب أن يكون 15 رقماً بالضبط");
      return;
    }
    const rcClean = rcNumber.replace(/[\s-]/g, "");
    if (!/^[0-9]{10,20}$/.test(rcClean)) {
      setSubmitError("رقم السجل التجاري (RC) يجب أن يكون 10-20 رقماً");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/vendors/kyb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationType: orgType,
          legalName: legalName.trim(),
          rcNumber: rcClean,
          nifNumber: nifClean,
          city: city.trim() || undefined,
          documents: picked.map((d) => ({ kind: d.kind, dataUrl: d.dataUrl })),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setSubmitError(json?.error ?? "تعذّر تقديم الطلب — حاول مجدداً");
        return;
      }
      if (json?.submission?.status === "ai_rejected") {
        setSubmitError(
          "لم تجتز الوثائق الفحص الذكي — حسّن جودة الصور واسحب الطلب ثم أعد التقديم"
        );
      } else {
        setFlash("تم استلام طلب توثيق الكيان — قيد المراجعة الإشرافية");
        setTimeout(() => setFlash(null), 4000);
      }
      setPicked([]);
      load();
    } catch {
      setSubmitError("تعذّر الاتصال بالخادم");
    } finally {
      setSubmitting(false);
    }
  };

  // التحيين: سحب الطلب الجاري → إعادة التقديم مفتوحة
  const withdraw = async () => {
    setWithdrawing(true);
    try {
      const res = await fetch("/api/vendors/kyb", { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error ?? "تعذّر سحب الطلب");
        return;
      }
      setFlash("سُحب الطلب — يمكنك إعادة التقديم بوثائق محسّنة الآن");
      setTimeout(() => setFlash(null), 4000);
      load();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setWithdrawing(false);
    }
  };

  const statusMeta = useMemo(() => {
    // حالة الطلب الفعلي أولوية — شارة المتجر فقط في غياب طلب
    const st = sub?.status ?? state?.vendor.kybStatus ?? "none";
    return STATUS_META[st] ?? { label: st, icon: Lock, tone: "text-white/40" };
  }, [state, sub]);

  if (loading) {
    return <Skeleton className="h-64 w-full rounded-[32px]" />;
  }

  // 401/403/404 — ليس بائعاً (أو لا متجر مرتبط): تخطٍّ صامت
  if (!state && !error) return null;

  const StatusIcon = statusMeta.icon;

  return (
    <GlassPanel
      variant="obsidian"
      gradientBorder
      className="w-full rounded-[32px] border-sovereign-gold/20 bg-sovereign-obsidian/90"
    >
      <div className="space-y-5 p-6" aria-label="توثيق الكيان التجاري KYB">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
              <Building2 className="h-5 w-5 text-sovereign-gold" />
            </div>
            <div>
              <h2 className="text-base font-black text-white">توثيق الكيان التجاري (KYB)</h2>
              <p className="text-[11px] font-bold text-white/40">
                السجل التجاري + الرقم الجبائي + الوثائق الداعمة — بوابة السحب للمتجر الموثّق
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-black",
                statusMeta.tone
              )}
            >
              <StatusIcon className="h-3.5 w-3.5" />
              {statusMeta.label}
            </span>
            <SovereignButton
              variant="ghost"
              size="sm"
              onClick={load}
              aria-label="تحديث حالة KYB"
            >
              <RefreshCw className="h-4 w-4" />
            </SovereignButton>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <p className="text-xs font-bold text-red-300">{error}</p>
          </div>
        )}
        {flash && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10 p-3"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-sovereign-gold" />
            <p className="text-[11px] font-bold text-sovereign-gold">{flash}</p>
          </div>
        )}

        {/* ── الطلب الحالي (إن وُجد) ── */}
        {sub && (
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="grid grid-cols-2 gap-3 text-[11px] font-bold sm:grid-cols-4">
              <div>
                <p className="text-white/35">الاسم التجاري</p>
                <p className="text-white">{sub.legalName}</p>
              </div>
              <div>
                <p className="text-white/35">السجل التجاري (RC)</p>
                <p className="text-white">{sub.rcNumber}</p>
              </div>
              <div>
                <p className="text-white/35">الرقم الجبائي (NIF)</p>
                <p className="text-white">{sub.nifNumber}</p>
              </div>
              <div>
                <p className="text-white/35">النوع</p>
                <p className="text-white">
                  {sub.organizationType === "organization" ? "منظمة/شركة" : "فرد (مؤسسة فردية)"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {sub.docs.map((d) => (
                <span
                  key={d.kind}
                  className={cn(
                    "flex items-center gap-1 rounded-full border px-3 py-1 text-[10px] font-bold",
                    d.verdict === "pass"
                      ? "border-green-500/30 bg-green-500/10 text-green-300"
                      : d.verdict === "fail"
                        ? "border-red-500/30 bg-red-500/10 text-red-300"
                        : "border-white/15 bg-white/5 text-white/50"
                  )}
                  title={d.findings.join(" · ")}
                >
                  <FileCheck2 className="h-3 w-3" />
                  {d.label} · {d.score}
                </span>
              ))}
            </div>

            {sub.decisionNote && (
              <p className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[11px] font-bold text-white/60">
                قرار المراجعة: {sub.decisionNote}
              </p>
            )}

            {state?.vendor.kybStatus !== "verified" && (
              <div className="flex items-center justify-between gap-3 border-t border-white/5 pt-3">
                <p className="text-[10px] font-bold text-white/40">
                  التحيين متاح — سحب الطلب يفتح إعادة التقديم بوثائق محسّنة فوراً
                </p>
                <SovereignButton
                  variant="ghost"
                  size="sm"
                  disabled={withdrawing}
                  onClick={withdraw}
                >
                  {withdrawing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Undo2 className="h-4 w-4" />
                  )}
                  تحيين الطلب (سحب)
                </SovereignButton>
              </div>
            )}
          </div>
        )}

        {/* ── نموذج التقديم — مخفي أثناء طلب جارٍ غير مرفوض ── */}
        {!formLocked && (
          <form onSubmit={submitKyb} className="space-y-4" noValidate>
            <UploadScopeCard />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[11px] font-black text-white/60">نوع الكيان</Label>
                <Select value={orgType} onValueChange={setOrgType}>
                  <SelectTrigger
                    aria-label="نوع الكيان"
                    className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="individual">فرد (مؤسسة فردية)</SelectItem>
                    <SelectItem value="organization">منظمة / شركة</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-black text-white/60">
                  الاسم التجاري المسجّل <span className="text-red-400">*</span>
                </Label>
                <Input
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  maxLength={120}
                  aria-label="الاسم التجاري المسجّل"
                  placeholder="كما في مستخرج CNRC"
                  className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/25"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-black text-white/60">
                  رقم السجل التجاري (RC) <span className="text-red-400">*</span>
                </Label>
                <Input
                  value={rcNumber}
                  onChange={(e) => setRcNumber(e.target.value)}
                  inputMode="numeric"
                  aria-label="رقم السجل التجاري"
                  placeholder="10-20 رقماً"
                  className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/25"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-black text-white/60">
                  الرقم الجبائي (NIF)
                </Label>
                <Input
                  value={nifNumber}
                  onChange={(e) => setNifNumber(e.target.value)}
                  inputMode="numeric"
                  aria-label="الرقم الجبائي NIF"
                  placeholder="15 رقماً بالضبط"
                  className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/25"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-black text-white/60">
                  الولاية / المدينة
                </Label>
                <Input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  maxLength={120}
                  aria-label="ولاية المقر"
                  placeholder="اختياري"
                  className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/25"
                />
              </div>
            </div>

            {/* ── الوثائق ── */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5 text-[11px] font-black text-white/60">
                <Landmark className="h-3 w-3 text-sovereign-gold" />
                الوثائق الإثباثية
              </Label>
              {DOC_KINDS.map((k) => {
                const pickedDoc = picked.find((d) => d.kind === k.kind);
                return (
                  <div
                    key={k.kind}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-[11px] font-black text-white">
                        {k.label}
                        {k.required && <span className="text-red-400">*</span>}
                        {pickedDoc && (
                          <BadgeCheck className="h-3.5 w-3.5 text-green-400" />
                        )}
                      </p>
                      <p className="truncate text-[10px] font-bold text-white/35">
                        {pickedDoc ? pickedDoc.fileName : k.hint}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {pickedDoc && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={pickedDoc.dataUrl}
                          alt={`معاينة ${k.label}`}
                          className="h-10 w-10 rounded-lg border border-white/10 object-cover"
                        />
                      )}
                      <SovereignButton
                        type="button"
                        variant={pickedDoc ? "ghost" : "secondary"}
                        size="sm"
                        onClick={() => {
                          setPendingKind(k.kind);
                          // الانتظار إطاراً واحداً — التحديث يثبّت النوع قبل فتح المُنتقي
                          requestAnimationFrame(() => fileRef.current?.click());
                        }}
                        aria-label={`رفع ${k.label}`}
                      >
                        {pickedDoc ? (
                          <Trash2 className="h-4 w-4" />
                        ) : (
                          <Upload className="h-4 w-4" />
                        )}
                        {pickedDoc ? "استبدال" : "رفع"}
                      </SovereignButton>
                      {pickedDoc && (
                        <button
                          type="button"
                          onClick={() => removePicked(k.kind)}
                          aria-label={`إزالة ${k.label}`}
                          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-white/40 transition hover:border-red-500/40 hover:text-red-400"
                        >
                          <XCircle className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {/* Input الملف المشترك — الكند يعيّن نوع الوثيقة المستهدفة */}
              <Input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                aria-label="اختيار ملف وثيقة"
                onChange={onPickDoc(pendingKind)}
                className="sr-only"
              />
            </div>

            {submitError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                <p className="text-[11px] font-bold text-red-300">{submitError}</p>
              </div>
            )}

            <SovereignButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={submitting || !picked.length}
              isLoading={submitting}
            >
              <FilePlus2 className="h-4 w-4" />
              تقديم طلب توثيق الكيان
            </SovereignButton>
          </form>
        )}
      </div>
    </GlassPanel>
  );
}
