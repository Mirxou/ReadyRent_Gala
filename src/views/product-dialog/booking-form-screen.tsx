// ═══════════════════════════════════════════════════════════════
// شاشة نموذج الحجز (المرحلة الافتراضية idle/waitlisted) — مستخرجة من
// product-dialog (اصطلاح views/<name>/) كما إخوتها في booking-screens.tsx.
// عرض خالص: تقرأ الحالة والمشتقات والمعالجات ولا تملك حالة جلب.
// ═══════════════════════════════════════════════════════════════

"use client";

import {
  BadgeCheck,
  CalendarDays,
  Clock3,
  Crown,
  Fingerprint,
  Heart,
  Loader2,
  MapPin,
  Repeat,
  ShieldCheck,
  ShoppingCart,
  Star,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { todayISO } from "@/lib/date";
import { formatDZD } from "@/lib/dzd";
import { KYC_REQUIRED_CODE } from "@/lib/kyc/codes";
import type { FeePayer, RecurrenceMode } from "@/lib/payments/escrow";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { TransactionShield } from "@/shared/components/sovereign/transaction-shield";
import { ProductHeartbeat } from "./product-heartbeat";
import { RecommendationsGrid } from "./recommendations-grid";
import type { RecommendationItem } from "./recommendations-grid";
import type { CatalogProduct, ReviewItem, SessionUser } from "../types";

export interface BookingFormScreenProps {
  product: CatalogProduct;
  user: SessionUser | null;
  /* ── حالة النموذج ── */
  startDate: string;
  setStartDate: (v: string) => void;
  endDate: string;
  setEndDate: (v: string) => void;
  size: string;
  setSize: (v: string) => void;
  color: string;
  setColor: (v: string) => void;
  notes: string;
  setNotes: (v: string) => void;
  feePayer: FeePayer;
  setFeePayer: (v: FeePayer) => void;
  recurrence: RecurrenceMode;
  setRecurrence: (v: RecurrenceMode) => void;
  cycles: number;
  setCycles: (v: number) => void;
  autoRenew: boolean;
  setAutoRenew: (v: boolean) => void;
  /* ── المشتقات (السيرفر هو الحكم النهائي عند السداد) ── */
  recurring: boolean;
  cycleDays: number;
  derivedEnd: string;
  days: number;
  total: number;
  depositPreview: number;
  chargePreview: number;
  insufficient: boolean;
  cyclePrice: number;
  projectedRental: number;
  /* ── الرحلة والانشغال ── */
  waitlisted: boolean;
  submitting: boolean;
  addingToCart: boolean;
  error: string | null;
  errorCode: string | null;
  success: string | null;
  /* ── بيانات كسولة (تقييمات + توصيات) ── */
  productReviews?: ReviewItem[];
  recommendations?: RecommendationItem[];
  /* ── المعالجات ── */
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onAddToCart: () => void;
  onJoinWaitlist: () => void;
  onWishlistToggle: (p: CatalogProduct) => void;
  wishlistBusy: boolean;
  onGoCart: () => void;
  onGoIdentity?: () => void;
  onClose: () => void;
}

/** ═══ الحالة الافتراضية: نموذج الحجز (أو تأكيد قائمة الانتظار) ═══ */
export function BookingFormScreen({
  product,
  user,
  startDate,
  setStartDate,
  endDate,
  setEndDate,
  size,
  setSize,
  color,
  setColor,
  notes,
  setNotes,
  feePayer,
  setFeePayer,
  recurrence,
  setRecurrence,
  cycles,
  setCycles,
  autoRenew,
  setAutoRenew,
  recurring,
  cycleDays,
  derivedEnd,
  days,
  total,
  depositPreview,
  chargePreview,
  insufficient,
  cyclePrice,
  projectedRental,
  waitlisted,
  submitting,
  addingToCart,
  error,
  errorCode,
  success,
  productReviews,
  recommendations,
  onSubmit,
  onAddToCart,
  onJoinWaitlist,
  onWishlistToggle,
  wishlistBusy,
  onGoCart,
  onGoIdentity,
  onClose,
}: BookingFormScreenProps) {
  // ضيق بالتحقق — القادم من parseJsonArray في الكتالوج unknown[]،
  // والقيم غير النصية لا تجري أبناء React أبداً
  const sizes = product.sizeOptions.filter(
    (s): s is string => typeof s === "string"
  );
  const colors = product.colorOptions.filter(
    (c): c is string => typeof c === "string"
  );

  return (
    <>
      <DialogHeader className="text-right">
        <DialogTitle className="text-lg font-black tracking-tight text-sovereign-gold">
          {product.nameAr}
        </DialogTitle>
        <DialogDescription className="text-xs leading-relaxed text-white/50">
          {product.description ?? "منتج سيادي موثّق عبر منصة STANDARD"}
        </DialogDescription>
      </DialogHeader>

      {/* Image + meta */}
      <div className="space-y-4">
        <div className="relative h-56 overflow-hidden rounded-[24px] bg-white/5">
          {product.primaryImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.primaryImage}
              alt={product.nameAr}
              className="h-full w-full object-cover"
            />
          )}
          {product.isPremium && (
            <span className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-sovereign-black/70 px-3 py-1 text-[9px] font-black text-sovereign-gold backdrop-blur">
              <Crown className="h-3 w-3" /> مميز
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px] font-bold text-white/60 sm:grid-cols-4">
          <span className="flex items-center gap-1">
            <Star className="h-3.5 w-3.5 fill-sovereign-gold text-sovereign-gold" />
            {product.rating.toFixed(1)}
          </span>
          {product.vendor && (
            <span className="flex items-center gap-1">
              {product.vendor.isVerified && (
                <BadgeCheck className="h-3.5 w-3.5 text-sovereign-gold/70" />
              )}
              {product.vendor.nameAr}
            </span>
          )}
          {product.locationName && (
            <span className="flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" />
              {product.locationName}
            </span>
          )}
          <span className="flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-sovereign-gold/70" />
            ثقة {product.trustScore}
          </span>
        </div>

        {/* نبض المنتج الحي — منقول من لمسات المانح (ProductHeartbeat) */}
        <ProductHeartbeat productId={product.id} className="justify-start" />
      </div>

      {/* Booking form */}
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label
              htmlFor="startDate"
              className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55"
            >
              تاريخ البداية
            </Label>
            <Input
              id="startDate"
              type="date"
              dir="ltr"
              required
              min={todayISO(0)}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white focus-visible:ring-sovereign-gold"
            />
          </div>
          <div className="space-y-1.5">
            <Label
              htmlFor="endDate"
              className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55"
            >
              تاريخ النهاية
            </Label>
            <Input
              id="endDate"
              type="date"
              dir="ltr"
              required={!recurring}
              disabled={recurring}
              min={startDate}
              value={recurring ? derivedEnd : endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white focus-visible:ring-sovereign-gold disabled:cursor-not-allowed disabled:opacity-60"
            />
            {recurring && (
              <p className="text-[9px] font-bold leading-relaxed text-sovereign-gold/80">
                تاريخ النهاية: يُشتق تلقائياً (الدورة {cycleDays} يوماً)
              </p>
            )}
          </div>
        </div>

        {/* ── الكراء المتكرر (درس PayRent: التحصيل الدوري المتكرر) — نفس أسلوب مجموعة «من يدفع الرسوم» ── */}
        {product.listingType === "rental" && (
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.15em] text-white/55">
              <Repeat className="h-3.5 w-3.5 text-sovereign-gold" />
              الكراء المتكرر
            </Label>
            <div
              role="radiogroup"
              aria-label="الكراء المتكرر"
              className="grid grid-cols-3 gap-1.5"
            >
              {(
                [
                  { v: "none", l: "مرة واحدة" },
                  { v: "weekly", l: "أسبوعي متكرر" },
                  { v: "monthly", l: "شهري متكرر" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  role="radio"
                  aria-checked={recurrence === opt.v}
                  onClick={() => setRecurrence(opt.v)}
                  className={
                    "min-h-[44px] rounded-xl border px-1 text-[10px] font-black leading-tight transition " +
                    (recurrence === opt.v
                      ? "border-sovereign-gold/60 bg-sovereign-gold/15 text-sovereign-gold"
                      : "border-white/10 text-white/45 hover:border-white/25 hover:text-white/70")
                  }
                >
                  {opt.l}
                </button>
              ))}
            </div>

            {recurring && (
              <div className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.02] p-3">
                {/* عدد الدورات 2-12 */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="cycles"
                    className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55"
                  >
                    عدد الدورات
                  </label>
                  <select
                    id="cycles"
                    value={cycles}
                    onChange={(e) => setCycles(Number(e.target.value))}
                    className="h-11 w-full appearance-none rounded-2xl border border-white/10 bg-white/5 text-sm font-bold text-white focus-visible:ring-sovereign-gold"
                    dir="rtl"
                  >
                    {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                      <option key={n} value={n} className="bg-sovereign-black">
                        {n === 2 ? "دورتان" : `${n} دورات`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* تجديد تلقائي من المحفظة */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoRenew}
                  aria-label="تجديد تلقائي من المحفظة"
                  onClick={() => setAutoRenew(!autoRenew)}
                  className={
                    "flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border px-3 text-right transition " +
                    (autoRenew
                      ? "border-sovereign-gold/60 bg-sovereign-gold/10"
                      : "border-white/10 bg-white/[0.02] hover:border-white/25")
                  }
                >
                  <span
                    className={
                      "text-[11px] font-black leading-tight " +
                      (autoRenew ? "text-sovereign-gold" : "text-white/55")
                    }
                  >
                    تجديد تلقائي من المحفظة
                  </span>
                  <span
                    aria-hidden="true"
                    dir="ltr"
                    className={cn(
                      "flex h-6 w-11 shrink-0 items-center rounded-full border px-0.5 transition",
                      autoRenew
                        ? "border-sovereign-gold/60 bg-sovereign-gold/25"
                        : "border-white/15 bg-white/5"
                    )}
                  >
                    <span
                      className={cn(
                        "h-4 w-4 rounded-full transition-all",
                        autoRenew
                          ? "ms-auto bg-sovereign-gold"
                          : "me-auto bg-white/40"
                      )}
                    />
                  </span>
                </button>
                <p className="text-[9.5px] leading-relaxed text-white/35">
                  يُحصّل دورة الكراء التالية تلقائياً من رصيد محفظتك قبل نهاية الدورة — بلا رسوم خفية.
                </p>
              </div>
            )}
          </div>
        )}

        {sizes.length > 0 && (
          <div className="space-y-1.5">
            <Label className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55">
              المقاس
            </Label>
            <div className="flex flex-wrap gap-2">
              {sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSize(s)}
                  className={cn(
                    "min-h-11 rounded-xl border px-5 text-xs font-bold transition",
                    size === s
                      ? "border-sovereign-gold bg-sovereign-gold/15 text-sovereign-gold"
                      : "border-white/10 text-white/60 hover:border-sovereign-gold/40"
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {colors.length > 0 && (
          <div className="space-y-1.5">
            <Label className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55">
              اللون
            </Label>
            <div className="flex flex-wrap gap-2">
              {colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={cn(
                    "min-h-11 rounded-xl border px-5 text-xs font-bold transition",
                    color === c
                      ? "border-sovereign-gold bg-sovereign-gold/15 text-sovereign-gold"
                      : "border-white/10 text-white/60 hover:border-sovereign-gold/40"
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Notes */}
        <div className="space-y-1.5">
          <Label
            htmlFor="notes"
            className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55"
          >
            ملاحظات للحجز (اختياري)
          </Label>
          <Input
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثال: أحتاج القياس قبل المناسبة بيومين"
            className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
          />
        </div>

        {/* Price breakdown */}
        <div className="space-y-2 rounded-[24px] border border-sovereign-gold/15 bg-sovereign-gold/[0.04] p-4">
          {/* درع المعاملة — عبارة حماية واحدة على مستوى المنتج (درس eBay/Airbnb) */}
          <TransactionShield size="sm" />
          <div className="flex items-center justify-between text-xs font-bold text-white/60">
            <span className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-sovereign-gold" />
              عدد الأيام
            </span>
            <span className="text-white">{recurring ? cycleDays : days || "—"}</span>
          </div>
          <div className="flex items-center justify-between text-xs font-bold text-white/60">
            <span>السعر لكل يوم</span>
            <span className="text-white">{formatDZD(product.pricePerDay)}</span>
          </div>
          <div className="flex items-center justify-between text-xs font-bold text-white/60">
            <span>الكراء</span>
            <span className="text-white">{formatDZD(total)}</span>
          </div>
          <div className="flex items-center justify-between text-xs font-bold text-white/60">
            <span>وديعة العناية (تُسترد عند سلامة الإرجاع)</span>
            <span className="text-white">{formatDZD(depositPreview)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-white/5 pt-2 text-sm font-black">
            <span className="text-white/80">الإجمالي المحتجز في الضمان</span>
            <span className="text-sovereign-gold">{formatDZD(chargePreview)}</span>
          </div>

          {/* ── الكراء المتكرر: بنود الدورات المقبلة (درس PayRent) ── */}
          {recurring && (
            <div className="space-y-2 border-t border-white/5 pt-2">
              <div className="flex items-center justify-between text-xs font-bold text-white/60">
                <span className="flex items-center gap-2">
                  <Repeat className="h-4 w-4 text-sovereign-gold" />
                  سعر الدورة الواحدة
                </span>
                <span className="text-white">{formatDZD(cyclePrice)}</span>
              </div>
              <div className="flex items-center justify-between text-xs font-bold text-white/60">
                <span>عدد الدورات</span>
                <span className="text-white">{cycles}</span>
              </div>
              <div className="flex items-center justify-between text-sm font-black">
                <span className="text-white/80">إجمالي الكراء عبر الدورات</span>
                <span className="text-sovereign-gold">{formatDZD(projectedRental)}</span>
              </div>
              <p className="text-[9.5px] leading-relaxed text-white/35">
                العرض أعلاه للدورة الأولى — كل دورة تُسدد وتُحرر وديعتها مستقلة.
              </p>
            </div>
          )}

          {/* ── خيار «من يدفع رسوم الخدمة» (درس RentSpree) + شفافية الرسوم (درس Vinted/Wise) ── */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[10px] font-black text-white/60">
                رسوم خدمة المنصة (≈ 10% من الكراء) — من يتحمّلها؟
              </p>
              <p className="text-[10px] font-bold text-sovereign-gold">
                {formatDZD(Math.round(total * 0.1))}
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="من يدفع رسوم الخدمة"
              className="grid grid-cols-3 gap-1.5"
            >
              {(
                [
                  { v: "vendor", l: "المؤجر (الوضع الافتراضي)" },
                  { v: "renter", l: "أتحمّلها أنا" },
                  { v: "split", l: "مناصفة" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  role="radio"
                  aria-checked={feePayer === opt.v}
                  onClick={() => setFeePayer(opt.v)}
                  className={
                    "min-h-[44px] rounded-xl border px-1 text-[10px] font-black leading-tight transition " +
                    (feePayer === opt.v
                      ? "border-sovereign-gold/60 bg-sovereign-gold/15 text-sovereign-gold"
                      : "border-white/10 text-white/45 hover:border-white/25 hover:text-white/70")
                  }
                >
                  {opt.l}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[9.5px] leading-relaxed text-white/35">
              {feePayer === "vendor"
                ? "تُقتطع من صافي المؤجر عند تحرير الضمان — لا تُضاف على حسابك إطلاقاً."
                : feePayer === "renter"
                  ? "تُضاف على حسابك وقت السداد (خارج المبلغ المحتجز — رسم خدمة غير محتجز، لا يُسترد بالإلغاء)."
                  : "النصف يُضاف على حسابك وقت السداد، والنصف الآخر يُقتطع من صافي المؤجر عند التحرير."}
            </p>
          </div>

          {product.listingType === "rental" && (
            <p className="text-[10px] leading-relaxed text-white/40">
              وديعة صريحة للمنتج أو 30% سيادية — يُحسم الوديعة والكراء معاً من المحفظة،
              ويبقيان محتجزين في ضمان المنصة حتى إتمام الإيجار (المادة 17).
            </p>
          )}
        </div>

        {insufficient && !success && !waitlisted && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            <p className="text-xs font-bold leading-relaxed text-amber-300">
              رصيد محفظتك {formatDZD(user?.walletBalance ?? 0)} لا يكفي — يمكن إنشاء الحجز
              والسداد لاحقاً بعد التعبئة من تبويب «المحفظة».
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <p className="text-xs font-bold leading-relaxed text-red-300">{error}</p>
          </div>
        )}

        {(errorCode === "UNAVAILABLE" || errorCode === "DATE_CONFLICT") && !waitlisted && (
          <SovereignButton
            type="button"
            variant="secondary"
            size="md"
            disabled={submitting}
            onClick={onJoinWaitlist}
            className="w-full"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Clock3 className="h-4 w-4" />
            )}
            انضم لقائمة الانتظار — أعلمني عند التوفر
          </SovereignButton>
        )}

        {errorCode === KYC_REQUIRED_CODE && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-2xl border border-sovereign-gold/40 bg-sovereign-gold/10 p-4"
          >
            <div className="flex items-center gap-3">
              <Fingerprint className="h-5 w-5 shrink-0 text-sovereign-gold" />
              <p className="text-xs font-bold leading-relaxed text-sovereign-gold">
                الحجز تعاقد مالي — يلزم توثيق الهوية أولاً (بوابة KYC).
              </p>
            </div>
            {onGoIdentity ? (
              <SovereignButton
                type="button"
                variant="secondary"
                size="md"
                onClick={() => {
                  onClose();
                  onGoIdentity();
                }}
              >
                <Fingerprint className="h-4 w-4" />
                وثّق هويتي الآن — قسم الهوية
              </SovereignButton>
            ) : null}
          </div>
        )}

        {waitlisted && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <p className="text-xs font-bold text-emerald-300">
              أُضفت لقائمة الانتظار — سنُعلمك فور توفر المنتج.
            </p>
          </div>
        )}

        {success && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <p className="text-xs font-bold leading-relaxed text-emerald-300">{success}</p>
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <SovereignButton
            type="submit"
            variant="primary"
            size="md"
            isLoading={submitting}
            className="flex-1"
          >
            <CalendarDays className="h-4 w-4" />
            {user ? "إنشاء الحجز" : "سجّل الدخول للحجز"}
          </SovereignButton>
          <button
            type="button"
            onClick={() => onWishlistToggle(product)}
            disabled={wishlistBusy}
            className={cn(
              "flex min-h-14 items-center justify-center gap-2 rounded-full border px-8 text-xs font-black transition",
              product.inWishlist
                ? "border-red-400/50 bg-red-500/15 text-red-300"
                : "border-white/15 text-white/60 hover:border-sovereign-gold/50 hover:text-sovereign-gold"
            )}
          >
            {wishlistBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Heart className={cn("h-4 w-4", product.inWishlist && "fill-current")} />
            )}
            {product.inWishlist ? "في المفضلة" : "أضف للمفضلة"}
          </button>
        </div>

        {/* ── إضافة للسلة: رحلة القديم للمنتجات المتعددة ── */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <SovereignButton
            type="button"
            variant="secondary"
            size="md"
            disabled={addingToCart || submitting}
            onClick={onAddToCart}
            className="flex-1"
          >
            {addingToCart ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShoppingCart className="h-4 w-4" />
            )}
            أضف إلى السلة
          </SovereignButton>
          {success && (
            <button
              type="button"
              onClick={onGoCart}
              className="flex min-h-14 items-center justify-center gap-2 rounded-full border border-sovereign-gold/40 bg-sovereign-gold/10 px-8 text-xs font-black text-sovereign-gold transition hover:border-sovereign-gold/70"
            >
              <ShoppingCart className="h-4 w-4" />
              اذهب إلى السلة
            </button>
          )}
        </div>
      </form>

      {/* ── تقييمات المستأجرين المعتمدة (جسر منتجات القديم) ── */}
      {productReviews && productReviews.length > 0 && (
        <section className="mt-5 border-t border-white/5 pt-4">
          <h3 className="mb-3 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
            <Star className="h-3.5 w-3.5 fill-sovereign-gold text-sovereign-gold" />
            تقييمات المستأجرين ({product.rating.toFixed(1)})
          </h3>
          <ul className="max-h-72 space-y-2 overflow-y-auto ps-1">
            {productReviews.map((rv) => (
              <li
                key={rv.id}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[11px] font-black text-white/85">
                    {rv.reviewerName ?? "مستأجر"}
                    {rv.isVerified && (
                      <BadgeCheck className="me-1 inline h-3.5 w-3.5 text-sovereign-gold/70" />
                    )}
                  </p>
                  <div className="flex shrink-0 items-center gap-0.5" aria-label={`تقييم ${rv.rating} من 5`}>
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={cn(
                          "h-3 w-3",
                          s <= rv.rating
                            ? "fill-sovereign-gold text-sovereign-gold"
                            : "text-white/20"
                        )}
                      />
                    ))}
                  </div>
                </div>
                {rv.comment && (
                  <p className="mt-1.5 text-[11px] font-bold leading-relaxed text-white/60">
                    {rv.comment}
                  </p>
                )}
                <p className="mt-1 text-[9px] font-bold text-white/30">
                  {new Date(rv.createdAt).toLocaleDateString("ar-DZ")}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ── توصيات ذكية: مستخرجة إلى ./recommendations-grid ── */}
      <RecommendationsGrid recommendations={recommendations} />
    </>
  );
}
