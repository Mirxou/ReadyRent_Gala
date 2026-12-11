"use client";

import React, { useEffect, useState } from "react";
import {
  Hammer,
  BadgeCheck,
  MapPin,
  Star,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  CalendarDays,
  Clock,
  Search,
  Sparkles,
  Users,
  Phone,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { IdentityShield } from "@/shared/components/sovereign/identity-shield";
import { cn } from "@/lib/utils";
import type { Artisan } from "./types";

/** خدمة دليل محلي مرتبطة بالحرفي وقابلة للحجز من حوار التفاصيل. */
interface ArtisanService {
  id: string;
  nameAr: string;
  city: string | null;
  rating: number;
  reviewCount: number;
  priceRange: string | null;
  descriptionAr: string | null;
  phone: string | null;
  whatsapp: string | null;
  isVerified: boolean;
}

/** حرفي + خدماته المرتبطة (لا علاقة مباشرة في المخطط — مطابقة صنعة/ولاية). */
interface ArtisanEntry extends Artisan {
  services: ArtisanService[];
}

interface ArtisansData {
  artisans: ArtisanEntry[];
}

/** نجوم التقييم الذهبية — لمسة بصرية منقولة من شبكة الحرفيين القديمة. */
function RatingStars({ rating, className }: { rating: number; className?: string }) {
  const full = Math.round(Math.max(0, Math.min(5, rating)));
  return (
    <span
      className={cn("flex items-center gap-0.5", className)}
      aria-label={`التقييم ${rating.toFixed(1)} من 5`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={cn(
            "h-3.5 w-3.5",
            i <= full
              ? "fill-sovereign-gold text-sovereign-gold"
              : "fill-white/5 text-white/20"
          )}
        />
      ))}
    </span>
  );
}

/** صف خدمة داخل حوار تفاصيل الحرفي + نموذج الحجز المصغّر. */
function ServiceBookingRow({ service }: { service: ArtisanService }) {
  const [date, setDate] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) {
      setError("يرجى اختيار تاريخ الحجز المفضل أولاً");
      setSuccess(null);
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/services/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: service.id,
          preferredDate: date,
          notes: notes.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = json?.error ?? json?.message_ar ?? json?.message;
        throw new Error(
          typeof msg === "string" && msg ? msg : "تعذّر إرسال طلب الحجز — حاول لاحقاً"
        );
      }
      const ok = json?.message_ar ?? json?.message;
      setSuccess(
        typeof ok === "string" && ok
          ? ok
          : "تم إرسال طلب الحجز بنجاح — سنتواصل معك قريباً"
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "تعذّر إرسال طلب الحجز — حاول لاحقاً"
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="flex flex-col gap-3 rounded-[24px] border border-white/10 bg-white/[0.02] p-4 transition hover:border-sovereign-gold/30">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h4 className="flex items-center gap-1.5 text-xs font-black text-white">
            {service.nameAr}
            {service.isVerified && (
              <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sovereign-gold" />
            )}
          </h4>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-bold text-white/40">
            {service.city && (
              <span className="flex items-center gap-1">
                <MapPin className="h-3 w-3" />
                {service.city}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Star className="h-3 w-3 fill-sovereign-gold text-sovereign-gold" />
              {service.rating.toFixed(1)}
              <span className="text-white/30">({service.reviewCount})</span>
            </span>
            {service.priceRange && (
              <span className="text-white/60">{service.priceRange}</span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {service.phone && (
            <a
              href={`tel:${service.phone}`}
              dir="ltr"
              aria-label="اتصال هاتفي"
              className="flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-bold text-white/60 transition hover:text-sovereign-gold"
            >
              <Phone className="h-3 w-3" />
            </a>
          )}
          {service.whatsapp && (
            <a
              href={`https://wa.me/${service.whatsapp.replace(/\D/g, "")}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 rounded-full border border-green-500/30 bg-green-500/10 px-2.5 py-1 text-[10px] font-black text-green-400 transition hover:bg-green-500/20"
            >
              واتساب
            </a>
          )}
        </div>
      </div>

      {service.descriptionAr && (
        <p className="text-[11px] leading-relaxed text-white/45">
          {service.descriptionAr}
        </p>
      )}

      {/* نموذج الحجز المصغّر — العقد ثابت: /api/services/book */}
      <form onSubmit={submit} className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2 transition focus-within:border-sovereign-gold/40">
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-sovereign-gold/70" />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              dir="ltr"
              aria-label="تاريخ الحجز المفضل"
              className="bg-transparent text-[11px] font-bold text-white outline-none [color-scheme:dark]"
            />
          </label>
          <SovereignButton type="submit" size="sm" isLoading={busy}>
            احجز
          </SovereignButton>
        </div>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="ملاحظات (اختياري)"
          maxLength={200}
          className="w-full rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] font-bold text-white placeholder:text-white/25 focus:border-sovereign-gold/40 focus:outline-none"
        />
        {success && (
          <p className="flex items-center gap-1.5 rounded-xl border border-green-500/25 bg-green-500/10 px-3 py-2 text-[11px] font-bold text-green-300">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {success}
          </p>
        )}
        {error && (
          <p className="flex items-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-[11px] font-bold text-red-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {error}
          </p>
        )}
      </form>
    </article>
  );
}

/** حوار تفاصيل الحرفي: الملف الكامل + الخدمات المرتبطة القابلة للحجز. */
function ArtisanDetail({ artisan }: { artisan: ArtisanEntry }) {
  return (
    <div className="space-y-5 p-6 sm:p-8">
      <DialogHeader className="space-y-3 text-right">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-sovereign-gold/25">
            {artisan.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={artisan.avatar}
                alt={artisan.nameAr}
                className="h-full w-full object-cover"
                loading="lazy"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-sovereign-gold/10">
                <Hammer className="h-7 w-7 text-sovereign-gold/70" />
              </div>
            )}
          </div>
          <div className="space-y-1">
            <DialogTitle className="flex items-center gap-2 text-lg font-black text-white">
              {artisan.nameAr}
              {artisan.isVerified && (
                <BadgeCheck className="h-5 w-5 shrink-0 text-sovereign-gold" />
              )}
            </DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-white/40">
              {artisan.specialtyAr && (
                <span className="rounded-full border border-sovereign-gold/20 bg-sovereign-gold/10 px-2.5 py-0.5 text-sovereign-gold/90">
                  {artisan.specialtyAr}
                </span>
              )}
              {artisan.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3 w-3" />
                  {artisan.location}
                </span>
              )}
              {artisan.responseTime && (
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {artisan.responseTime}
                </span>
              )}
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>

      {/* إحصائيات الثقة */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-white/10 bg-white/[0.02] p-4">
        <div className="flex items-center gap-1.5">
          <RatingStars rating={artisan.rating} />
          <span className="text-[11px] font-black text-white/70">
            {artisan.rating.toFixed(1)}
          </span>
        </div>
        <IdentityShield
          status={artisan.isVerified ? "verified" : "unverified"}
          trustScore={artisan.trustScore}
          showLabel={false}
        />
        <span className="text-[10px] font-bold text-white/40">
          {artisan.completedOrders} طلب مكتمل
        </span>
      </div>

      {artisan.bioAr && (
        <p className="rounded-[24px] border border-white/10 bg-white/[0.02] p-4 text-xs leading-relaxed text-white/60">
          {artisan.bioAr}
        </p>
      )}

      {artisan.specialties.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {artisan.specialties.map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-white/5 px-2.5 py-1 text-[10px] font-bold text-white/50"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* الخدمات المرتبطة */}
      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <Sparkles className="h-4 w-4 text-sovereign-gold" />
          خدمات مرتبطة قابلة للحجز
        </h3>
        {artisan.services.length > 0 ? (
          <div className="space-y-3">
            {artisan.services.map((s) => (
              <ServiceBookingRow key={s.id} service={s} />
            ))}
          </div>
        ) : (
          <p className="rounded-[24px] border border-white/10 bg-white/[0.02] p-4 text-center text-[11px] font-bold text-white/40">
            لا توجد خدمات مرتبطة بهذا الحرفي حالياً
          </p>
        )}
      </div>
    </div>
  );
}

/** دليل الحرفيين — أنامل ذهبية: شبكة بطاقات + حوار تفاصيل مع حجز الخدمات. */
export function ArtisansView() {
  const [data, setData] = useState<ArtisansData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [crafts, setCrafts] = useState<string[]>([]);
  const [activeCat, setActiveCat] = useState("");
  const [selected, setSelected] = useState<ArtisanEntry | null>(null);

  const load = () => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (activeCat) params.set("category", activeCat);
    const qs = params.toString();
    fetch(`/api/artisans${qs ? `?${qs}` : ""}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData({
          artisans: Array.isArray(json?.artisans)
            ? (json.artisans as ArtisanEntry[])
            : [],
        });
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل دليل الحرفيين — حاول مجدداً"))
      .finally(() => setLoading(false));
  };

  // رقائق الصناعات تُجلب مرة واحدة بلا مرشّحات كي تبقى ثابتة أثناء التصفية
  const loadCrafts = () => {
    fetch("/api/artisans?limit=50")
      .then(async (res) => {
        if (!res.ok) return;
        const json = await res.json();
        const list: ArtisanEntry[] = Array.isArray(json?.artisans)
          ? json.artisans
          : [];
        const names = list
          .map((a) => a.specialtyAr)
          .filter((s): s is string => typeof s === "string" && s.length > 0);
        setCrafts(Array.from(new Set(names)));
      })
      .catch(() => {});
  };

  useEffect(load, [q, activeCat]);

  useEffect(loadCrafts, []);

  const hasFilters = q !== "" || activeCat !== "";
  const resetFilters = () => {
    setQInput("");
    setQ("");
    setActiveCat("");
  };

  return (
    <section aria-label="دليل الحرفيين" className="w-full max-w-5xl space-y-5">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Hammer className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">
              دليل الحرفيين
            </h2>
            <p className="text-[11px] font-bold text-white/40">
              أنامل ذهبية جزائرية — حرفيون موثقون بدرجات ثقة
            </p>
          </div>
        </div>
        <SovereignButton
          variant="ghost"
          size="sm"
          onClick={() => {
            load();
            loadCrafts();
          }}
          aria-label="تحديث دليل الحرفيين"
        >
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {/* البحث الحر */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setQ(qInput.trim());
        }}
        className="relative"
      >
        <Search className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
        <input
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          placeholder="ابحث باسم الحرفي أو صنعته..."
          aria-label="البحث في دليل الحرفيين"
          className="h-12 w-full rounded-2xl border border-white/10 bg-white/[0.03] pr-12 pl-4 text-xs font-bold text-white transition placeholder:text-white/30 focus:border-sovereign-gold/40 focus:outline-none"
        />
      </form>

      {/* رقائق الصناعات */}
      {crafts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setActiveCat("")}
            className={cn(
              "rounded-full border px-4 py-2 text-[11px] font-black transition",
              activeCat === ""
                ? "border-sovereign-gold/50 bg-sovereign-gold/10 text-sovereign-gold"
                : "border-white/10 bg-white/[0.03] text-white/50 hover:text-white/80"
            )}
          >
            الكل
          </button>
          {crafts.map((craft) => (
            <button
              key={craft}
              onClick={() => setActiveCat(craft)}
              className={cn(
                "rounded-full border px-4 py-2 text-[11px] font-black transition",
                activeCat === craft
                  ? "border-sovereign-gold/50 bg-sovereign-gold/10 text-sovereign-gold"
                  : "border-white/10 bg-white/[0.03] text-white/50 hover:text-white/80"
              )}
            >
              {craft}
            </button>
          ))}
          {hasFilters && (
            <button
              onClick={resetFilters}
              className="rounded-full border border-sovereign-gold/30 px-4 py-2 text-[11px] font-black text-sovereign-gold/80 transition hover:bg-sovereign-gold/10"
            >
              مسح الفلاتر
            </button>
          )}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-64 rounded-[28px] bg-white/5" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {!loading && !error && data && data.artisans.length === 0 && (
        <div className="flex flex-col items-center gap-4 rounded-[32px] border border-white/10 bg-sovereign-obsidian/60 p-12 text-center">
          <Users className="h-10 w-10 text-white/20" />
          <p className="text-sm font-bold text-white/50">
            لا يوجد حرفيون مطابقون لبحثك حالياً
          </p>
          {hasFilters && (
            <SovereignButton variant="secondary" size="sm" onClick={resetFilters}>
              إعادة تعيين البحث
            </SovereignButton>
          )}
        </div>
      )}

      {/* شبكة بطاقات الحرفيين */}
      {!loading && !error && data && data.artisans.length > 0 && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {data.artisans.map((a, i) => (
            <button
              key={a.id}
              onClick={() => setSelected(a)}
              aria-label={`تفاصيل ${a.nameAr}`}
              style={{ animationDelay: `${Math.min(i, 6) * 0.08}s` }}
              className="animate-fade-up group flex w-full flex-col items-center gap-3 rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-6 text-right backdrop-blur-xl transition duration-500 hover:border-sovereign-gold/40"
            >
              <div className="h-20 w-20 overflow-hidden rounded-full border-2 border-sovereign-gold/20 transition-colors duration-500 group-hover:border-sovereign-gold/50">
                {a.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={a.avatar}
                    alt={a.nameAr}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-sovereign-gold/10">
                    <Hammer className="h-8 w-8 text-sovereign-gold/70" />
                  </div>
                )}
              </div>

              <h3 className="flex items-center gap-1.5 text-sm font-black text-white transition-colors group-hover:text-sovereign-gold">
                {a.nameAr}
                {a.isVerified && (
                  <BadgeCheck
                    className="h-4 w-4 shrink-0 text-sovereign-gold"
                    aria-label="حرفي موثق"
                  />
                )}
              </h3>

              {a.specialtyAr && (
                <span className="rounded-full border border-sovereign-gold/20 bg-sovereign-gold/10 px-3 py-1 text-[11px] font-bold text-sovereign-gold/80">
                  {a.specialtyAr}
                </span>
              )}

              <div className="flex items-center gap-1.5">
                <RatingStars rating={a.rating} />
                <span className="text-[11px] font-black text-white/70">
                  {a.rating.toFixed(1)}
                </span>
              </div>

              {a.location && (
                <p className="flex items-center gap-1 text-[11px] font-bold text-white/40">
                  <MapPin className="h-3 w-3" />
                  {a.location}
                </p>
              )}

              {a.bioAr && (
                <p className="line-clamp-2 text-center text-[11px] leading-relaxed text-white/45">
                  {a.bioAr}
                </p>
              )}

              <div className="mt-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-white/5 pt-4 text-[10px] font-bold text-white/40">
                <span className="text-sovereign-gold/70">
                  ثقة {a.trustScore}/100
                </span>
                <span>{a.completedOrders} طلب مكتمل</span>
                {a.responseTime && (
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {a.responseTime}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* حوار تفاصيل الحرفي */}
      <Dialog
        open={!!selected}
        onOpenChange={(o) => !o && setSelected(null)}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[90vh] w-full gap-0 overflow-y-auto rounded-[32px] border-sovereign-gold/20 bg-sovereign-obsidian/95 p-0 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl sm:max-w-2xl"
        >
          {selected && <ArtisanDetail artisan={selected} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
