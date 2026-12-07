"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Scale,
  Gavel,
  FileWarning,
  RefreshCw,
  AlertCircle,
  ChevronDown,
  MessageSquare,
  History,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import type { DisputeItem, LedgerCase, BookingItem } from "./types";
import { formatDZD } from "./types";

const CLAIM_TYPES = [
  { value: "damage", label: "تلف في المنتج" },
  { value: "non_delivery", label: "عدم التسليم" },
  { value: "quality", label: "جودة دون الوصف" },
  { value: "general", label: "نزاع عام" },
];

interface JusticeData {
  mine: DisputeItem[];
  ledger: LedgerCase[];
}

/** قسم العدالة: نزاعاتي + فتح نزاع + السجل العام للمحسومة. */
export function JusticeView({
  session,
  refreshKey,
  onRequireLogin,
  onDisputeCreated,
}: {
  session: { id: string } | null;
  refreshKey: number;
  onRequireLogin: () => void;
  onDisputeCreated: () => void;
}) {
  const [data, setData] = useState<JusticeData | null>(null);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // Form state
  const [formBooking, setFormBooking] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formType, setFormType] = useState("damage");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/disputes")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل ملفات العدالة — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load, session, refreshKey]);

  // حجوزات المستخدم (لاختيار الحجز المتنازع عليه) — تُجلب فقط عند وجود جلسة
  useEffect(() => {
    if (!session) return;
    fetch("/api/bookings")
      .then(async (res) => {
        const json = await res.json();
        if (res.ok && Array.isArray(json.bookings)) setBookings(json.bookings);
      })
      .catch(() => {});
  }, [session, refreshKey]);

  const eligibleBookings = (
    session ? bookings : []
  ).filter((b) => b.status === "completed" || b.status === "active");

  const submitDispute = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    setOkMsg(null);
    if (!session) {
      onRequireLogin();
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/disputes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: formBooking,
          title: formTitle,
          description: formDesc,
          claimType: formType,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(json?.error ?? "تعذّر فتح النزاع — حاول مجدداً");
        return;
      }
      setOkMsg(`تم فتح ملف النزاع «${json.dispute?.title ?? formTitle}» بنجاح`);
      setFormBooking("");
      setFormTitle("");
      setFormDesc("");
      load();
      onDisputeCreated();
    } catch {
      setFormError("تعذّر الاتصال بالخادم");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-label="قسم العدالة والنزاعات" className="w-full max-w-4xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Scale className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">ميثاق العدالة</h2>
            <p className="text-[11px] font-bold text-white/40">
              فتح النزاعات، متابعتها، والسجل العام الشفاف للمحسومة
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث العدالة">
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {/* ── فتح نزاع جديد ── */}
      <GlassPanel
        variant="obsidian"
        gradientBorder
        className="rounded-[32px] p-6"
      >
        <h3 className="flex items-center gap-2 text-sm font-black text-white">
          <Gavel className="h-4 w-4 text-sovereign-gold" />
          فتح ملف نزاع جديد
        </h3>

        {!session ? (
          <div className="mt-4 flex flex-col items-start gap-3">
            <p className="text-xs leading-relaxed text-white/50">
              فتح النزاعات متاح للأعضاء المسجّلين فقط — سجّل دخولك للاستفادة من ميثاق العدالة.
            </p>
            <SovereignButton variant="secondary" size="sm" onClick={onRequireLogin}>
              تسجيل الدخول
            </SovereignButton>
          </div>
        ) : eligibleBookings.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-white/10 p-4 text-center text-[11px] font-bold text-white/35">
            لا توجد حجوزات مكتملة أو قيد التنفيذ لفتح نزاع عليها
          </p>
        ) : (
          <form onSubmit={submitDispute} className="mt-5 space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="text-[11px] font-black text-white/60">
                  الحجز المتنازع عليه
                </Label>
                <Select value={formBooking} onValueChange={setFormBooking} dir="rtl">
                  <SelectTrigger className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-right text-xs text-white">
                    <SelectValue placeholder="اختر الحجز" />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {eligibleBookings.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.productName ?? "حجز"} · {formatDZD(b.totalPrice)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-[11px] font-black text-white/60">نوع الادعاء</Label>
                <Select value={formType} onValueChange={setFormType} dir="rtl">
                  <SelectTrigger className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-right text-xs text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {CLAIM_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="dispute-title" className="text-[11px] font-black text-white/60">
                عنوان النزاع
              </Label>
              <Input
                id="dispute-title"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="مثال: تلف في منطقة التطريز"
                className="h-11 rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="dispute-desc" className="text-[11px] font-black text-white/60">
                تفصيل الادعاء (اختياري)
              </Label>
              <Textarea
                id="dispute-desc"
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                rows={3}
                placeholder="اشرح ما حدث بالتفصيل ليساعد وسيط العدالة..."
                className="rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
              />
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                <p className="text-[11px] font-bold text-red-300">{formError}</p>
              </div>
            )}
            {okMsg && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-2xl border border-green-500/30 bg-green-500/10 p-3"
              >
                <History className="h-3.5 w-3.5 shrink-0 text-green-400" />
                <p className="text-[11px] font-bold text-green-300">{okMsg}</p>
              </div>
            )}

            <SovereignButton
              type="submit"
              variant="primary"
              size="md"
              isLoading={submitting}
              className="w-full"
            >
              فتح ملف النزاع
            </SovereignButton>
          </form>
        )}
      </GlassPanel>

      {/* ── نزاعاتي ── */}
      {loading ? (
        <Skeleton className="h-48 rounded-[32px] bg-white/5" />
      ) : (
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
            <FileWarning className="h-4 w-4 text-sovereign-gold" />
            نزاعاتي
            {data?.mine.length ? (
              <span className="rounded-full bg-sovereign-gold/10 px-2 py-0.5 text-[10px] text-sovereign-gold">
                {data.mine.length}
              </span>
            ) : null}
          </h3>

          {!session || data?.mine.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-[11px] font-bold text-white/35">
              {session ? "لا نزاعات مفتوحة باسمك — سجل نظيف" : "سجّل الدخول لعرض نزاعاتك"}
            </p>
          ) : (
            data?.mine.map((d) => {
              const open = openId === d.id;
              return (
                <article
                  key={d.id}
                  className="overflow-hidden rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 backdrop-blur-xl"
                >
                  <button
                    onClick={() => setOpenId(open ? null : d.id)}
                    className="flex w-full items-center justify-between gap-4 p-5 text-right transition hover:bg-white/[0.03]"
                    aria-expanded={open}
                  >
                    <div className="space-y-1.5">
                      <h4 className="text-sm font-black text-white">{d.title}</h4>
                      <p className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-white/40">
                        <span className="rounded-full bg-white/5 px-2 py-0.5">
                          {d.claimLabel}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5",
                            d.status === "resolved"
                              ? "bg-green-500/10 text-green-400"
                              : d.status === "filed"
                                ? "bg-amber-500/10 text-amber-400"
                                : "bg-sovereign-gold/10 text-sovereign-gold"
                          )}
                        >
                          {d.statusLabel}
                        </span>
                        <span>{formatDZD(d.claimedAmount)}</span>
                      </p>
                    </div>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-white/40 transition",
                        open && "rotate-180"
                      )}
                    />
                  </button>

                  {open && (
                    <div className="border-t border-white/5 bg-black/20 p-5">
                      <ol className="max-h-72 space-y-3 overflow-y-auto">
                        {d.messages.map((m) => (
                          <li
                            key={m.id}
                            className={cn(
                              "flex gap-3",
                              m.type === "system" && "opacity-70"
                            )}
                          >
                            <span
                              className={cn(
                                "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                                m.type === "system"
                                  ? "bg-white/5 text-white/40"
                                  : m.isMine
                                    ? "bg-sovereign-gold/15 text-sovereign-gold"
                                    : "bg-white/10 text-white/70"
                              )}
                            >
                              {m.type === "system" ? (
                                <History className="h-3.5 w-3.5" />
                              ) : (
                                <MessageSquare className="h-3.5 w-3.5" />
                              )}
                            </span>
                            <div className="space-y-0.5">
                              <p className="text-xs leading-relaxed text-white/75">
                                {m.message}
                              </p>
                              <p dir="ltr" className="text-[9px] font-mono text-white/25">
                                {new Date(m.createdAt).toLocaleString("ar-DZ")}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* ── سجل العدالة العام ── */}
      <div className="space-y-4">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <Scale className="h-4 w-4 text-sovereign-gold" />
          السجل العام — محسومة بشفافية
        </h3>
        {loading ? (
          <Skeleton className="h-32 rounded-[28px] bg-white/5" />
        ) : data && data.ledger.length > 0 ? (
          <div className="space-y-3">
            {data.ledger.map((c) => (
              <article
                key={c.id}
                className="flex items-start justify-between gap-4 rounded-[24px] border border-white/10 bg-white/[0.03] p-5"
              >
                <div className="space-y-1">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-sovereign-gold/70">
                    {c.claimLabel}
                  </p>
                  <p className="text-xs leading-relaxed text-white/60">
                    {c.description}
                  </p>
                  <p dir="ltr" className="text-[9px] font-mono text-white/25">
                    {new Date(c.resolvedAt).toLocaleDateString("ar-DZ")}
                  </p>
                </div>
                <div className="shrink-0 text-center">
                  <p className="text-[10px] font-bold text-white/35">قيمة الادعاء</p>
                  <p className="text-sm font-black text-white/80">
                    {formatDZD(c.claimedAmount)}
                  </p>
                  <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-[9px] font-black text-green-400">
                    حُسمت بعدالة
                  </span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-[11px] font-bold text-white/35">
            لا أحكام محسومة بعد
          </p>
        )}
      </div>
    </section>
  );
}
