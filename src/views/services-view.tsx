"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Building2,
  CalendarCheck,
  Camera,
  CheckCircle2,
  ChefHat,
  Clock,
  Flower2,
  MapPin,
  Music,
  PartyPopper,
  RefreshCw,
  Sparkles,
  Star,
  StickyNote,
  Video,
  Wrench,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";
import type { GuideService } from "./types";
import { apiGet, apiSend } from "@/lib/api-client";
import { formatDZD } from "@/lib/dzd";
import { todayISO } from "@/lib/date";

/* ─────────────────────────────────────────────────────────────
   خدمات المناسبات — نقل صفحة /services القديمة إلى SPA السيادي.
   القديم: hero + شبكة فئات + بطاقات خدمات + حوار حجز + CTA.
   الجديد: نفس البنية مضغوطة في شريط رأس/شرائح فئات/شبكة بطاقات
   وحوار حجز (تاريخ + ملاحظات + وصل نجاح) بتصميم داكن وذهبي.
   ───────────────────────────────────────────────────────────── */

interface ServicesCategory {
  id: string;
  nameAr: string;
  nameEn: string | null;
  slug: string;
  icon: string | null;
  serviceCount: number;
}

interface ServicesData {
  categories: ServicesCategory[];
  services: GuideService[];
}

/** وصل الحجز المُرجَع من /api/services/book */
interface BookingReceipt {
  id: string;
  status: string;
  productName: string | null;
  startDate: string | null;
  serviceId: string;
  message: string;
}

/* ── أيقونات الفئات: القديم خزّنها كنص (icon في المخطط) — نحوّلها لمكوّن ── */
const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Camera,
  Sparkles,
  Music,
  Building2,
  Flower2,
  PartyPopper,
  Video,
  ChefHat,
};

function CategoryIcon({ icon, className }: { icon: string | null; className?: string }) {
  const Comp = (icon && CATEGORY_ICONS[icon]) || Wrench;
  return <Comp className={className} />;
}

/* ── مدة تقديرية للخدمة (لا حقل مدة في المخطط — بطاقة من نوع الفئة) ── */
const DURATION_LABELS: Record<string, string> = {
  photography: "جلسة حتى 4 ساعات",
  videography: "جلسة حتى 4 ساعات",
  makeup: "جلسة حتى 3 ساعات",
  dj: "سهرة كاملة",
  halls: "يوم كامل",
  decoration: "تركيب يوم المناسبة",
  "party-planning": "تنظيم متكامل",
  catering: "حسب عدد الضيوف",
};

function durationLabel(slug: string | null): string {
  return (slug && DURATION_LABELS[slug]) || "حسب الاتفاق";
}

/* ── السعر: priceRange نص ("15000 - 35000 د.ج") → أدنى سعر منسق بدج ── */
function formatServicePrice(priceRange: string | null): string | null {
  if (!priceRange) return null;
  const match = priceRange.match(/\d[\d\s.,]*/);
  if (!match) return priceRange;
  const min = parseInt(match[0].replace(/[\s.,]/g, ""), 10);
  if (!Number.isFinite(min) || min <= 0) return priceRange;
  return `من ${formatDZD(min)}`;
}

/** خانة فارغة آمنة لعرض تاريخ الوصل */
function displayDate(iso: string | null): string {
  return iso ?? "غير محدد";
}

/* ═══════════════════════════════════════════════════════════════
   حوار الحجز — نقل booking-dialog القديم:
   اسم الخدمة (للقراءة) + التاريخ + ملاحظات + تأكيد بحالة تحميل،
   ثم وصل نجاح داخل الحوار بدل إغلاقه فوراً (عرف التطبيق الجديد).
   ═══════════════════════════════════════════════════════════════ */
function ServiceBookingDialog({
  service,
  open,
  onOpenChange,
  onBooked,
}: {
  service: GuideService;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBooked?: () => void;
}) {
  const [preferredDate, setPreferredDate] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);

  const reset = useCallback(() => {
    setPreferredDate("");
    setNotes("");
    setError(null);
    setReceipt(null);
    setSubmitting(false);
  }, []);

  const handleOpenChange = useCallback(
    (o: boolean) => {
      if (!o) reset();
      onOpenChange(o);
    },
    [onOpenChange, reset]
  );

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (receipt) return;

    if (!preferredDate) {
      setError("اختر تاريخ المناسبة أولاً");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const r = await apiSend<{ booking?: BookingReceipt; error?: string }>(
        "/api/services/book",
        "POST",
        {
          serviceId: service.id,
          preferredDate,
          notes: notes.trim() || undefined,
        }
      );
      if (!r.ok) {
        setError(
          r.error === "تعذّر الاتصال بالخادم"
            ? "تعذّر الاتصال بالخادم — تحقّق من الشبكة"
            : r.error || "تعذّر معالجة الحجز — حاول لاحقاً"
        );
        return;
      }
      if (!r.data?.booking) {
        setError(r.data?.error ?? "تعذّر معالجة الحجز — حاول لاحقاً");
        return;
      }
      setReceipt(r.data.booking);
      // S3: الحجز أُنشئ — الصدفة ترفع مفتاح التحديث (حجوزات/إشعارات تبقى حية)
      onBooked?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        dir="rtl"
        className="max-h-[90vh] max-w-lg overflow-y-auto rounded-[32px] border-sovereign-gold/20 bg-sovereign-obsidian/95 p-6 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl sm:p-8"
      >
        <DialogHeader className="text-right">
          <DialogTitle className="text-xl font-black tracking-tight text-sovereign-gold">
            {receipt ? "وصل الحجز" : "احجز خدمة"}
          </DialogTitle>
          <DialogDescription className="text-xs font-bold text-white/50">
            {receipt
              ? "استُلم طلبك بنجاح — هذه تفاصيله"
              : "أدخل تفاصيل الحجز لتأكيد طلبك"}
          </DialogDescription>
        </DialogHeader>

        {receipt ? (
          /* ── وصل النجاح (عوض إغلاق الحوار فوراً في القديم) ── */
          <div className="mt-4 space-y-4">
            <div className="flex items-start gap-3 rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-sovereign-gold" />
              <div className="space-y-1">
                <p className="text-sm font-black text-white">
                  {receipt.message}
                </p>
                <p className="text-[11px] font-bold text-white/50">
                  تابع حالة الطلب من «حجوزاتي» — سيتواصل معك مزوّد الخدمة
                </p>
              </div>
            </div>
            <dl className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="font-bold text-white/40">رقم الحجز</dt>
                <dd dir="ltr" className="font-black text-white/80">
                  {receipt.id.slice(0, 10)}…
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="font-bold text-white/40">الخدمة</dt>
                <dd className="font-black text-white">{receipt.productName}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="font-bold text-white/40">التاريخ المطلوب</dt>
                <dd dir="ltr" className="font-black text-white/80">
                  {displayDate(receipt.startDate)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="font-bold text-white/40">الحالة</dt>
                <dd>
                  <span className="rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10 px-3 py-1 text-[10px] font-black text-sovereign-gold">
                    قيد الانتظار
                  </span>
                </dd>
              </div>
            </dl>
            <SovereignButton
              variant="secondary"
              className="w-full"
              onClick={() => handleOpenChange(false)}
            >
              تم — إغلاق
            </SovereignButton>
          </div>
        ) : (
          /* ── النموذج (نقل حرفي لحوار القديم) ── */
          <form onSubmit={submit} className="mt-2 space-y-5">
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-bold text-sovereign-gold/80">
                <Sparkles className="h-4 w-4" />
                اسم الخدمة
              </Label>
              <Input
                value={service.nameAr}
                readOnly
                dir="rtl"
                className="h-11 cursor-not-allowed border-sovereign-gold/20 bg-white/5 text-white opacity-80"
              />
              {service.priceRange && (
                <p className="text-[11px] font-black text-white/60">
                  {formatServicePrice(service.priceRange) ?? service.priceRange}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-bold text-sovereign-gold/80">
                <CalendarCheck className="h-4 w-4" />
                تاريخ المناسبة <span className="text-red-400/70">*</span>
              </Label>
              <Input
                type="date"
                value={preferredDate}
                min={todayISO()}
                onChange={(e) => setPreferredDate(e.target.value)}
                dir="ltr"
                required
                className="h-11 border-sovereign-gold/20 bg-white/5 text-white focus:border-sovereign-gold/50 [color-scheme:dark]"
              />
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-sm font-bold text-sovereign-gold/80">
                <StickyNote className="h-4 w-4" />
                ملاحظات إضافية
              </Label>
              <Textarea
                placeholder="أضف أي تفاصيل أو طلبات خاصة..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                dir="rtl"
                className="min-h-[80px] border-sovereign-gold/20 bg-white/5 text-white placeholder:text-white/30 focus:border-sovereign-gold/50"
              />
            </div>

            {error && (
              <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                <p className="text-xs font-bold text-red-300">{error}</p>
              </div>
            )}

            <SovereignButton
              type="submit"
              size="lg"
              variant="primary"
              disabled={submitting}
              isLoading={submitting}
              withShimmer
              className="h-12 w-full rounded-xl text-sm font-black"
            >
              {submitting ? "جارٍ التأكيد..." : "تأكيد الحجز"}
              {!submitting && <ArrowLeft className="h-4 w-4" />}
            </SovereignButton>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ═══════════════════════════════════════════════════════════════
   خدمات المناسبات — العرض الرئيسي
   ═══════════════════════════════════════════════════════════════ */
export function ServicesView({
  session,
  onRequireAuth,
  onRequireRefresh,
}: {
  session: { id: string } | null;
  onRequireAuth: () => void;
  /** بعد حجز خدمة: يُبلَّغ الصدفة لترفع مفتاح التحديث العام (إغلاق S3) */
  onRequireRefresh?: () => void;
}) {
  const [data, setData] = useState<ServicesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCat, setActiveCat] = useState("");
  const [bookingService, setBookingService] = useState<GuideService | null>(null);
  const [bookingOpen, setBookingOpen] = useState(false);

  const gridRef = useRef<HTMLDivElement>(null);

  /* أيقونة الخدمة = أيقونة فئتها (من قائمة الفئات المحمّلة) */
  const catIconBySlug = useMemo(() => {
    const map = new Map<string, string | null>();
    data?.categories.forEach((c) => map.set(c.slug, c.icon));
    return map;
  }, [data]);

  const load = useCallback(() => {
    const qs = activeCat ? `?category=${encodeURIComponent(activeCat)}` : "";
    apiGet<ServicesData>(`/api/services${qs}`)
      .then((r) => {
        if (!r.ok) {
          setError(
            r.error === "تعذّر الاتصال بالخادم"
              ? "تعذّر تحميل الخدمات — حاول مجدداً"
              : r.error || "تعذّر تحميل الخدمات — حاول مجدداً"
          );
          return;
        }
        // استجابة 200 بلا جسم JSON — تعامَل كفشل تحميل كما في القديم
        if (!r.data) {
          setError("تعذّر تحميل الخدمات — حاول مجدداً");
          return;
        }
        setData(r.data);
        setError(null);
      })
      .finally(() => setLoading(false));
    // ملاحظة: لا setState متزامن (قاعدة set-state-in-effect) — الهيكل
    // يبقى معروضاً عند تغيير الفئة حتى تصل النتائج الجديدة
  }, [activeCat]);

  useEffect(() => {
    load();
  }, [load]);

  /* بوابة الدخول الأمامية: الضيف لا يفتح حوار الحجز أصلاً —
     الحوار يفتح حوار المصادقة الموحد بدلاً منه (الحارس الخلفي 401 يبقى خط الدفاع) */
  const openBooking = useCallback(
    (service: GuideService) => {
      if (!session) {
        onRequireAuth();
        return;
      }
      setBookingService(service);
      setBookingOpen(true);
    },
    [session, onRequireAuth]
  );

  const handleBookingOpenChange = useCallback((open: boolean) => {
    setBookingOpen(open);
    if (!open) setBookingService(null);
  }, []);

  const activeCatName =
    data?.categories.find((c) => c.slug === activeCat)?.nameAr ?? null;

  const services = data?.services ?? [];

  return (
    <section aria-label="خدمات المناسبات" className="w-full max-w-6xl space-y-8">
      {/* ── شريط الرأس (نقل hero-section القديم مضغوطاً) ── */}
      <div className="relative overflow-hidden rounded-[32px] border border-sovereign-gold/15 bg-sovereign-obsidian/60 p-6 backdrop-blur-xl md:p-8">
        <div className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[480px] -translate-x-1/2 rounded-full bg-sovereign-gold/10 blur-[120px]" />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-3 text-right">
            <span className="inline-block rounded-full border border-sovereign-gold/20 bg-sovereign-gold/5 px-4 py-1.5 text-[10px] font-black tracking-[0.3em] text-sovereign-gold">
              خدمات المناسبات
            </span>
            <h2 className="text-2xl font-black tracking-tight text-white md:text-3xl">
              كل ما تحتاجه لـ
              <span className="text-sovereign-gold"> مناسبتك المثالية</span>
            </h2>
            <p className="text-xs font-bold text-white/40">
              مصورون، مكياج، قاعات وديكور — مزودون جزائريون موثقون بحجز مباشر
            </p>
          </div>
          <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث الخدمات">
            <RefreshCw className="h-4 w-4" />
            تحديث
          </SovereignButton>
        </div>
      </div>

      {/* ── شرائح الفئات (نقل شبكة الفئات القديمة كرقائق بمرشح) ── */}
      {data && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActiveCat("")}
            className={cn(
              "flex items-center gap-2 rounded-full border px-4 py-2 text-[11px] font-black transition",
              activeCat === ""
                ? "border-sovereign-gold/50 bg-sovereign-gold/10 text-sovereign-gold"
                : "border-white/10 bg-white/[0.03] text-white/50 hover:border-sovereign-gold/30 hover:text-white/80"
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            الكل
          </button>
          {data.categories.map((c) => (
            <button
              key={c.id}
              onClick={() => setActiveCat(activeCat === c.slug ? "" : c.slug)}
              className={cn(
                "flex items-center gap-2 rounded-full border px-4 py-2 text-[11px] font-black transition",
                activeCat === c.slug
                  ? "border-sovereign-gold/50 bg-sovereign-gold/10 text-sovereign-gold"
                  : "border-white/10 bg-white/[0.03] text-white/50 hover:border-sovereign-gold/30 hover:text-white/80"
              )}
            >
              <CategoryIcon icon={c.icon} className="h-3.5 w-3.5" />
              {c.nameAr}
              <span className="text-white/30">({c.serviceCount})</span>
            </button>
          ))}
        </div>
      )}

      {/* ── عنوان قسم الخدمات (نقل featured-services القديم) ── */}
      {data && (
        <div className="flex items-end justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[10px] font-black tracking-[0.3em] text-sovereign-gold/60">
              {activeCat ? "نتائج التصفية" : "الأفضل تقييماً"}
            </p>
            <h3 className="text-lg font-black tracking-tight text-white md:text-xl">
              {activeCatName ? (
                <>
                  خدمات <span className="text-sovereign-gold">{activeCatName}</span>
                </>
              ) : (
                <>
                  خدمات <span className="text-sovereign-gold">مميزة</span>
                </>
              )}
            </h3>
          </div>
          {activeCat && (
            <button
              onClick={() => setActiveCat("")}
              className="flex items-center gap-2 text-[11px] font-black text-sovereign-gold transition-all hover:gap-3"
            >
              <span>عرض الكل</span>
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-64 rounded-[32px] bg-white/5" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {/* ── بطاقات الخدمات ── */}
      {!loading && !error && (
        <div ref={gridRef} className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {services.length === 0 && (
            <div className="col-span-full rounded-[32px] border border-white/10 bg-white/[0.02] p-10 text-center">
              <p className="text-sm font-bold text-white/50">
                {activeCat
                  ? "لا توجد خدمات في هذا التصنيف حالياً"
                  : "لا توجد خدمات حالياً"}
              </p>
            </div>
          )}
          {services.map((s) => {
            const price = formatServicePrice(s.priceRange);
            return (
              <article
                key={s.id}
                className="flex flex-col gap-4 rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 p-6 backdrop-blur-xl transition hover:border-sovereign-gold/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {/* أيقونة الخدمة = أيقونة فئتها (بيانات البذر بلا imageUrl) */}
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sovereign-gold/25 bg-gradient-to-br from-sovereign-gold/15 to-transparent">
                      <CategoryIcon
                        icon={s.category ? catIconBySlug.get(s.category.slug) ?? null : null}
                        className="h-6 w-6 text-sovereign-gold"
                      />
                    </div>
                    <div className="space-y-1">
                      <h4 className="flex items-center gap-1.5 text-sm font-black text-white">
                        {s.nameAr}
                        {s.isVerified && <BadgeCheck className="h-4 w-4 text-sovereign-gold" />}
                      </h4>
                      <p className="flex items-center gap-1 text-[11px] font-bold text-white/40">
                        {s.category?.nameAr && (
                          <span className="rounded-full bg-white/5 px-2 py-0.5">
                            {s.category.nameAr}
                          </span>
                        )}
                        {s.city && (
                          <>
                            <MapPin className="h-3 w-3" />
                            {s.city}
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 rounded-full border border-sovereign-gold/20 bg-sovereign-gold/5 px-2.5 py-1 text-[11px] font-black text-sovereign-gold">
                    <Star className="h-3 w-3" />
                    {s.rating.toFixed(1)}
                    <span className="text-white/30">({s.reviewCount})</span>
                  </span>
                </div>

                {s.descriptionAr && (
                  <p className="line-clamp-2 text-xs leading-relaxed text-white/50">
                    {s.descriptionAr}
                  </p>
                )}

                <div className="flex items-center justify-between text-[11px] font-black">
                  {price ? (
                    <span className="text-sovereign-gold/90">{price}</span>
                  ) : (
                    <span className="text-white/40">السعر حسب الطلب</span>
                  )}
                  <span className="flex items-center gap-1 text-white/50">
                    <Clock className="h-3 w-3" />
                    {durationLabel(s.category?.slug ?? null)}
                  </span>
                </div>

                <div className="mt-auto border-t border-white/5 pt-4">
                  <SovereignButton
                    variant="primary"
                    size="sm"
                    className="w-full rounded-xl"
                    onClick={() => openBooking(s)}
                  >
                    احجز الآن
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </SovereignButton>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ── شريط الدعوة السفلي (نقل cta-section القديم) ── */}
      {!loading && !error && (
        <div className="relative overflow-hidden rounded-[32px] border border-sovereign-gold/15 bg-sovereign-obsidian/60 p-8 text-center backdrop-blur-xl md:p-12">
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sovereign-gold/10 blur-[140px]" />
          <div className="relative z-10 mx-auto max-w-2xl space-y-4">
            <p className="text-[10px] font-black tracking-[0.3em] text-sovereign-gold/60">
              مناسبتك تنتظرك
            </p>
            <h3 className="text-xl font-black tracking-tight text-white md:text-2xl">
              اكتشف جميع <span className="text-sovereign-gold">الخدمات</span>
            </h3>
            <p className="text-xs font-bold leading-relaxed text-white/40">
              اعثر على أفضل مزودي الخدمات في الجزائر — من المصورين المحترفين إلى
              دي جي الحفلات، كل ما تحتاجه لمناسبتك المثالية.
            </p>
            <SovereignButton
              variant="primary"
              size="md"
              withShimmer
              onClick={() => {
                setActiveCat("");
                gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              اكتشف جميع الخدمات
              <ArrowLeft className="h-4 w-4" />
            </SovereignButton>
          </div>
        </div>
      )}

      {/* حوار الحجز لخدمة محددة */}
      {bookingService && (
        <ServiceBookingDialog
          service={bookingService}
          open={bookingOpen}
          onOpenChange={handleBookingOpenChange}
          onBooked={onRequireRefresh}
        />
      )}
    </section>
  );
}
