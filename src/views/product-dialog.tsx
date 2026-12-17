"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  CalendarDays,
  Crown,
  Heart,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
  Star,
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Clock3,
  ShoppingCart,
  Repeat,
  Fingerprint,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { TransactionShield } from "@/shared/components/sovereign/transaction-shield";
import { ProductHeartbeat } from "@/features/analytics/components/product-heartbeat";
import type { CatalogProduct, SessionUser } from "./types";
import { formatDZD } from "./types";

interface ProductDialogProps {
  product: CatalogProduct | null;
  user: SessionUser | null;
  onClose: () => void;
  onRequireLogin: () => void;
  onWishlistToggle: (p: CatalogProduct) => void;
  wishlistBusy: boolean;
  onBookingCreated: (walletBalance: number) => void;
  /** الانتقال إلى تبويب حجوزاتي بعد السداد الناجح */
  onGoBookings: () => void;
  /** الانتقال إلى تبويب السلة بعد الإضافة الناجحة */
  onGoCart: () => void;
  /** الانتقال إلى قسم الهوية عند اعتراض بوابة KYC (15-KYC-KYB) */
  onGoIdentity?: () => void;
  /** إشعار الصفحة بتغيّر عدد عناصر السلة */
  onCartChange: () => void;
}

interface CreatedBooking {
  id: string;
  quote: {
    days: number;
    rent: number;
    deposit: number;
    charge: number;
    serviceFee?: number;
    feePayer?: "vendor" | "renter" | "split";
    renterFeeShare?: number;
    /* ── الكراء المتكرر — تُعاد من الخادم عند recurrence ≠ none ── */
    recurrence?: string;
    cycles?: number;
    cyclePrice?: number;
    projectedRental?: number;
  };
}

/* ── التوصيات الذكية من /api/products/[id]/recommendations ── */
interface RecommendationItem {
  id: string;
  nameAr: string;
  pricePerDay: number;
  primaryImage: string | null;
  rating: number;
}

/* ── تقييمات المستأجرين المعتمدة من /api/reviews?product_id= ── */
interface ReviewItem {
  id: string;
  reviewerName: string | null;
  rating: number;
  comment: string | null;
  isVerified: boolean;
  createdAt: string;
}

function todayISO(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

/**
 * رحلة الحجز الحرفية من القديم — خطوتان داخل الحوار:
 * ① إنشاء الحجز (pending/none بلا خصم) → ② السداد من المحفظة
 * (confirmed/held + دفعة + مسودة عقد). تعارض التواريخ/عدم التوفر → قائمة انتظار.
 */
export function ProductDialog(props: ProductDialogProps) {
  const { product, onClose } = props;
  return (
    <Dialog open={!!product} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        dir="rtl"
        className="max-h-[90vh] max-w-lg overflow-y-auto rounded-[32px] border-sovereign-gold/20 bg-sovereign-obsidian/95 p-6 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl sm:p-8"
      >
        {product && (
          <ProductDialogBody key={product.id} {...props} product={product} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ProductDialogBody({
  product,
  user,
  onClose,
  onRequireLogin,
  onWishlistToggle,
  wishlistBusy,
  onBookingCreated,
  onGoBookings,
  onGoCart,
  onGoIdentity,
  onCartChange,
}: Omit<ProductDialogProps, "product"> & {
  product: CatalogProduct;
}) {
  const [startDate, setStartDate] = useState(todayISO(1));
  const [endDate, setEndDate] = useState(todayISO(3));
  const [size, setSize] = useState("");
  const [color, setColor] = useState("");
  const [notes, setNotes] = useState("");
  // خيار «من يدفع رسوم الخدمة» (درس RentSpree) — الافتراضي التاريخي: المؤجر
  const [feePayer, setFeePayer] = useState<"vendor" | "renter" | "split">("vendor");
  // ── الكراء المتكرر (درس PayRent) — none/weekly/monthly ──
  const [recurrence, setRecurrence] = useState<"none" | "weekly" | "monthly">("none");
  const [cycles, setCycles] = useState(3);
  const [autoRenew, setAutoRenew] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [waitlisted, setWaitlisted] = useState(false);

  // رحلة الخطوتين: إنشاء → سداد
  const [created, setCreated] = useState<CreatedBooking | null>(null);
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState<{ charge: number; walletBalance: number } | null>(null);
  const [addingToCart, setAddingToCart] = useState(false);

  // ── توصيات ذكية: جلب كسول مرة واحدة لكل معرّف منتج (ذاكرة مؤقتة بالمعرّف) ──
  const [recsByProduct, setRecsByProduct] = useState<Record<string, RecommendationItem[]>>({});
  const recsFetchedRef = useRef<Set<string>>(new Set());

  // ── تقييمات المعتمدين: نفس آلية الجلب الكسول بالمعرّف ──
  const [reviewsByProduct, setReviewsByProduct] = useState<Record<string, ReviewItem[]>>({});
  const reviewsFetchedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const pid = product.id;
    if (reviewsFetchedRef.current.has(pid)) return;
    reviewsFetchedRef.current.add(pid);
    fetch(`/api/reviews?product_id=${encodeURIComponent(pid)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { reviews?: ReviewItem[] } | null) => {
        const list = Array.isArray(data?.reviews) ? data.reviews : [];
        setReviewsByProduct((prev) => ({ ...prev, [pid]: list.slice(0, 6) }));
      })
      .catch(() => {
        setReviewsByProduct((prev) => ({ ...prev, [pid]: [] }));
      });
  }, [product.id]);

  // فشل صامت: لا شيء أثناء التحميل/الخطأ/قائمة فارغة (سلوك الوصيّة)
  const productReviews = reviewsByProduct[product.id];

  useEffect(() => {
    const pid = product.id;
    if (recsFetchedRef.current.has(pid)) return;
    recsFetchedRef.current.add(pid);

    // ملاحظة: لا استخدام لعلَم cancelled — في وضع React StrictMode يُركَّب
    // التأثير مرتين على نفس النسخة: الجلب الأول يُلغى بالتنظيف والثاني يمنعه
    // حارس المرجع، فتبقى التوصيات فارغة للأبد. تحديث حالة مُرَكَّبة آمن في React 18+.
    fetch(`/api/products/${pid}/recommendations`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { recommendations?: RecommendationItem[] } | null) => {
        const list = Array.isArray(data?.recommendations) ? data.recommendations : [];
        setRecsByProduct((prev) => ({ ...prev, [pid]: list.slice(0, 4) }));
      })
      .catch(() => {
        setRecsByProduct((prev) => ({ ...prev, [pid]: [] }));
      });
  }, [product.id]);

  // فشل صامت: لا شيء أثناء التحميل/الخطأ/قائمة فارغة (سلوك الوصيّة)
  const recommendations = recsByProduct[product.id];

  const resetFlow = () => {
    setCreated(null);
    setPaid(null);
    setError(null);
    setErrorCode(null);
    setSuccess(null);
    setWaitlisted(false);
  };

  // عدد الأيام — حرفي من القديم: ceil(الفرق/يوم) بحدّ أدنى 1
  const days = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const s = new Date(`${startDate}T00:00:00`).getTime();
    const e = new Date(`${endDate}T00:00:00`).getTime();
    if (isNaN(s) || isNaN(e) || e < s) return 0;
    return Math.max(1, Math.ceil((e - s) / 86_400_000));
  }, [startDate, endDate]);

  // ── الكراء المتكرر: الدورة الأولى 7 أيام (أسبوعي) أو 30 يوماً (شهري)،
  // وتاريخ النهاية يُشتق تلقائياً (UTC-آمن) — المستخدم يختار البداية فقط.
  const recurring = recurrence !== "none";
  const cycleDays = recurrence === "weekly" ? 7 : recurrence === "monthly" ? 30 : 0;
  const derivedEnd = useMemo(() => {
    if (!recurring || !startDate) return "";
    const d = new Date(`${startDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + cycleDays);
    return d.toISOString().slice(0, 10);
  }, [recurring, startDate, cycleDays]);
  // أيام العرض الفعلية: طول الدورة الأولى عند التكرار، وإلا نطاق التواريخ
  const effDays = recurring ? cycleDays : days;

  const total = product.pricePerDay * Math.max(0, effDays);
  const sizes = product.sizeOptions as string[];
  const colors = product.colorOptions as string[];

  // الوديعة المعروضة (استباقية — السيرفر هو الحكم النهائي عند السداد)
  const depositPreview = useMemo(() => {
    const explicit = Math.round(Math.max(0, product.depositAmount ?? 0));
    if (explicit > 0) return explicit;
    return Math.ceil(Math.max(0, total) * 0.3);
  }, [product.depositAmount, total]);
  const chargePreview = total + depositPreview;
  const insufficient = user ? user.walletBalance < chargePreview : false;

  const cyclePrice = recurring ? product.pricePerDay * cycleDays : 0;
  const projectedRental = recurring ? cyclePrice * cycles : 0;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    setSuccess(null);

    if (!user) {
      onRequireLogin();
      return;
    }
    if (product.listingType !== "rental") {
      setError("البيع المباشر قيد التفعيل — تواصل مع البائع");
      return;
    }
    if (!startDate || (recurring ? cycleDays <= 0 : days <= 0)) {
      setError("اختر نطاق تواريخ صالحاً");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          startDate,
          endDate: recurring ? derivedEnd : endDate,
          size: size || null,
          color: color || null,
          notes: notes || null,
          feePayer,
          // الكراء المتكرر (درس PayRent) — الخادم يشتق النهاية ويهمل endDate
          recurrence,
          cycles: recurring ? cycles : 1,
          autoRenew: recurring ? autoRenew : false,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر إنشاء الحجز — حاول مجدداً");
        setErrorCode(data?.code ?? null);
        return;
      }
      // الخطوة ① تمت — pending/none بلا خصم. ننتقل لعرض السداد.
      setCreated({ id: data.booking.id, quote: data.quote });
      setSuccess(null);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  const payNow = async () => {
    if (!created) return;
    setPaying(true);
    setError(null);
    try {
      const res = await fetch(`/api/bookings/${created.id}/pay`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر إتمام السداد — حاول مجدداً");
        setErrorCode(data?.code ?? null);
        return;
      }
      // الخطوة ② تمت — confirmed/held + عقد مسودة
      setPaid({ charge: data.charge, walletBalance: data.walletBalance });
      onBookingCreated(data.walletBalance);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setPaying(false);
    }
  };

  // ── إضافة للسلة (رحلة القديم: اجمع عدة منتجات ثم أخرجها دفعة واحدة) ──
  const addToCart = async () => {
    if (!user) {
      onRequireLogin();
      return;
    }
    if (product.listingType !== "rental") {
      setError("البيع المباشر قيد التفعيل — تواصل مع البائع");
      return;
    }
    if (days <= 0) {
      setError("اختر نطاق تواريخ صالحاً قبل الإضافة للسلة");
      return;
    }
    setAddingToCart(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          startDate,
          endDate,
          size: size || null,
          color: color || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر إضافة العنصر للسلة — حاول مجدداً");
        setErrorCode(data?.code ?? null);
        return;
      }
      setSuccess(
        `أُضيف «${product.nameAr}» إلى سلتك (${startDate} ← ${endDate}) — أكمل الإخراج من تبويب السلة`
      );
      onCartChange();
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setAddingToCart(false);
    }
  };

  const joinWaitlist = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, preferredStart: startDate }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر الانضمام لقائمة الانتظار");
        return;
      }
      setWaitlisted(true);
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setSubmitting(false);
    }
  };

  // ═══ حالة: تم السداد والاعتماد ═══
  if (paid) {
    return (
      <>
        <DialogHeader className="text-right">
          <DialogTitle className="flex items-center gap-2 text-lg font-black tracking-tight text-sovereign-gold">
            <CheckCircle2 className="h-5 w-5" />
            تم تأكيد الحجز
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-white/50">
            حجز «{product.nameAr}» مؤكد الآن — المبلغ محتجز في ضمان المنصة ومسودة عقدك
            جاهزة للتوقيع.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-3 rounded-[24px] border border-sovereign-gold/15 bg-sovereign-gold/[0.04] p-4 text-xs font-bold text-white/60">
          <div className="flex items-center justify-between">
            <span>المحتجز في الضمان</span>
            <span className="font-black text-sovereign-gold">{formatDZD(paid.charge)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>رصيد محفظتك بعد السداد</span>
            <span className="text-white">{formatDZD(paid.walletBalance)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-white/5 pt-2">
            <span>الوديعة</span>
            <span className="text-white/60">تُسترد إلى محفظتك عند سلامة الإرجاع</span>
          </div>
          {/* الكراء المتكرر: الإجمالي المتوقع عبر الدورات (درس PayRent) */}
          {created?.quote?.recurrence &&
            created.quote.recurrence !== "none" &&
            created.quote.cycles &&
            created.quote.cyclePrice != null && (
              <div className="flex items-center justify-between border-t border-white/5 pt-2">
                <span className="flex items-center gap-2">
                  <Repeat className="h-3.5 w-3.5 text-sovereign-gold" />
                  عقد متكرر
                </span>
                <span className="font-black text-sovereign-gold">
                  {created.quote.cycles} دورة × {formatDZD(created.quote.cyclePrice)} — الدورة
                  الأولى مؤكدة
                </span>
              </div>
            )}
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <SovereignButton variant="primary" size="md" onClick={onGoBookings}>
            <CalendarDays className="h-4 w-4" />
            متابعة الحجز من «حجوزاتي»
          </SovereignButton>
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-full border border-white/15 py-3 text-[11px] font-black text-white/60 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
          >
            إغلاق ومتابعة التصفح
          </button>
        </div>
      </>
    );
  }

  // ═══ حالة: الحجز أُنشئ — عرض السداد ═══
  if (created) {
    const q = created.quote;
    return (
      <>
        <DialogHeader className="text-right">
          <DialogTitle className="text-lg font-black tracking-tight text-sovereign-gold">
            سداد حجز «{product.nameAr}»
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-white/50">
            أُنشئ الحجز بانتظار السداد (valid لمدة محددة) — أكمل الدفع من محفظتك
            ليُؤكد ويُحتجز المبلغ في الضمان مع مسودة عقد.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-2 text-xs font-bold text-white/60">
          {/* درع المعاملة — بنود الحماية الثلاثة عند السداد */}
          <TransactionShield size="sm" showPillars />
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Clock3 className="h-4 w-4 text-sovereign-gold" />
              مدة الإيجار
            </span>
            <span className="text-white">
              {q.days} يوم × {formatDZD(product.pricePerDay)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>الكراء</span>
            <span className="text-white">{formatDZD(q.rent)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>وديعة العناية (تُسترد)</span>
            <span className="text-white">{formatDZD(q.deposit)}</span>
          </div>
          {/* رسوم الخدمة بشفافية (Vinted/Wise) — حصة المستأجر عند اختيارها */}
          {(q.renterFeeShare ?? 0) > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-white/50">
                رسوم خدمة الحماية (حصّتك — خيار «من يدفع»)
              </span>
              <span className="text-white/80">{formatDZD(q.renterFeeShare ?? 0)}</span>
            </div>
          )}
          <div className="flex items-center justify-between rounded-2xl border border-sovereign-gold/15 bg-sovereign-gold/[0.04] p-3">
            <span className="text-white/80">الإجمالي المحتجز في الضمان</span>
            <span className="text-base font-black text-sovereign-gold">
              {formatDZD(q.charge)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>رصيد محفظتك</span>
            <span
              className={cn(
                user && user.walletBalance < q.charge + (q.renterFeeShare ?? 0)
                  ? "text-red-300"
                  : "text-white"
              )}
            >
              {formatDZD(user?.walletBalance ?? 0)}
            </span>
          </div>
        </div>

        {user && user.walletBalance < q.charge + (q.renterFeeShare ?? 0) && (
          <div
            role="alert"
            className="mt-3 flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            <p className="text-xs font-bold leading-relaxed text-amber-300">
              الرصيد لا يكفي (المطلوب {formatDZD(q.charge + (q.renterFeeShare ?? 0))}) — عبّئ المحفظة من تبويب
              «المحفظة» ثم أكمل السداد من «حجوزاتي».
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <p className="text-xs font-bold leading-relaxed text-red-300">{error}</p>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2">
          <SovereignButton
            variant="primary"
            size="md"
            disabled={
              paying ||
              (user ? user.walletBalance < q.charge + (q.renterFeeShare ?? 0) : false)
            }
            onClick={() => void payNow()}
          >
            {paying ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CreditCard className="h-4 w-4" />
            )}
            ادفع من المحفظة واحجز الآن
          </SovereignButton>
          <button
            type="button"
            onClick={() => {
              resetFlow();
            }}
            className="w-full rounded-full border border-white/15 py-3 text-[11px] font-black text-white/60 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
          >
            الرجوع لتعديل التواريخ
          </button>
        </div>
        <p className="mt-2 text-center text-[10px] leading-relaxed text-white/35">
          بديل بيئة الاختبار لبوابة Chargily — يُنشأ عقد إيجار قانوني تلقائياً بعد السداد
        </p>
      </>
    );
  }

  // ═══ الحالة الافتراضية: نموذج الحجز ═══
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
      <form onSubmit={submit} className="space-y-4">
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
                  onClick={() => setAutoRenew((v) => !v)}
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
                          ? "ml-auto bg-sovereign-gold"
                          : "mr-auto bg-white/40"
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
              رصيد محفظتك {formatDZD(user!.walletBalance)} لا يكفي — يمكن إنشاء الحجز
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
            onClick={() => void joinWaitlist()}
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

        {errorCode === "KYC_REQUIRED" && (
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
            onClick={() => void addToCart()}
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
          <ul className="max-h-72 space-y-2 overflow-y-auto pl-1">
            {productReviews.map((rv) => (
              <li
                key={rv.id}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[11px] font-black text-white/85">
                    {rv.reviewerName ?? "مستأجر"}
                    {rv.isVerified && (
                      <BadgeCheck className="mr-1 inline h-3.5 w-3.5 text-sovereign-gold/70" />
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

      {/* ── توصيات ذكية: بطاقات أفقية مدمجة (عرض فقط — الحوار مكتفٍ بذاته بلا onSelect) ── */}
      {recommendations && recommendations.length > 0 && (
        <section className="mt-5 border-t border-white/5 pt-4">
          <h3 className="mb-2 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-white/55">
            <Sparkles className="h-3.5 w-3.5 text-sovereign-gold" />
            توصيات ذكية
          </h3>
          <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
            {recommendations.map((r) => (
              <div
                key={r.id}
                className="w-36 shrink-0 rounded-2xl border border-white/10 bg-white/5 p-2"
              >
                <div className="flex h-20 items-center justify-center overflow-hidden rounded-xl bg-white/5">
                  {r.primaryImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={r.primaryImage}
                      alt={r.nameAr}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Sparkles className="h-5 w-5 text-white/20" />
                  )}
                </div>
                <p className="mt-1.5 truncate text-[11px] font-bold text-white/80" title={r.nameAr}>
                  {r.nameAr}
                </p>
                <p className="mt-0.5 text-[10px] font-black text-sovereign-gold">
                  {formatDZD(r.pricePerDay)}/اليوم
                </p>
                <p className="mt-0.5 flex items-center gap-1 text-[10px] font-bold text-white/50">
                  <Star className="h-3 w-3 fill-sovereign-gold text-sovereign-gold" />
                  {r.rating.toFixed(1)}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
