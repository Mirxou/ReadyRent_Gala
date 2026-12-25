"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { todayISO } from "@/lib/date";
import { apiGet, apiSend } from "@/lib/api-client";
import { PaidConfirmation, PayScreen } from "./product-dialog/booking-screens";
import { BookingFormScreen } from "./product-dialog/booking-form-screen";
import type { RecommendationItem } from "./product-dialog/recommendations-grid";
import type { CatalogProduct, ReviewItem, SessionUser } from "./types";
import type { FeePayer, RecurrenceMode } from "@/lib/payments/escrow";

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
    feePayer?: FeePayer;
    renterFeeShare?: number;
    /* ── الكراء المتكرر — تُعاد من الخادم عند recurrence ≠ none ── */
    recurrence?: string;
    cycles?: number;
    cyclePrice?: number;
    projectedRental?: number;
  };
}

/* التوصيات الذكية — الشبكة مستخرجة إلى ./product-dialog/recommendations-grid */
/* الشاشات الثلاث مستخرجة إلى ./product-dialog/ — المنسّق يحمل الحالة والعوائد المبكرة */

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
  const [feePayer, setFeePayer] = useState<FeePayer>("vendor");
  // ── الكراء المتكرر (درس PayRent) — none/weekly/monthly ──
  const [recurrence, setRecurrence] = useState<RecurrenceMode>("none");
  const [cycles, setCycles] = useState(3);
  const [autoRenew, setAutoRenew] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // ── رحلة الحجز: اتحاد مميّز واحد — التوليفات المستحيلة غير ممثلة
  // (لا يمكن paid بلا booking، ولا paying متزامن مع paid). أعمال
  // الانشغال المتوازية (submitting/addingToCart) مستقلة لأنها تتصاحب فعلاً.
  type FlowPhase =
    | { phase: "idle" }
    | { phase: "created"; booking: CreatedBooking }
    | { phase: "paying"; booking: CreatedBooking }
    | { phase: "paid"; booking: CreatedBooking; charge: number; walletBalance: number }
    | { phase: "waitlisted" };
  const [flow, setFlow] = useState<FlowPhase>({ phase: "idle" });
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
    apiGet<{ reviews?: ReviewItem[] }>(`/api/reviews?productId=${encodeURIComponent(pid)}`).then(
      (r) => {
        const data = r.ok ? r.data : null;
        const list = Array.isArray(data?.reviews) ? data.reviews : [];
        setReviewsByProduct((prev) => ({ ...prev, [pid]: list.slice(0, 6) }));
      }
    );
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
    apiGet<{ recommendations?: RecommendationItem[] }>(
      `/api/products/${pid}/recommendations`
    ).then((r) => {
      const data = r.ok ? r.data : null;
      const list = Array.isArray(data?.recommendations) ? data.recommendations : [];
      setRecsByProduct((prev) => ({ ...prev, [pid]: list.slice(0, 4) }));
    });
  }, [product.id]);

  // فشل صامت: لا شيء أثناء التحميل/الخطأ/قائمة فارغة (سلوك الوصيّة)
  const recommendations = recsByProduct[product.id];

  const resetFlow = () => {
    // المُعيّن الوحيد للرحلة + تصفير الرسائل المستقلة
    setFlow({ phase: "idle" });
    setError(null);
    setErrorCode(null);
    setSuccess(null);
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
      const res = await apiSend<{ booking: { id: string }; quote: CreatedBooking["quote"] }>(
        "/api/bookings",
        "POST",
        {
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
        }
      );
      if (!res.ok) {
        setError(res.error || "تعذّر إنشاء الحجز — حاول مجدداً");
        // رمز الخادم محمول الآن في العميل الموحد (code) — دلالة KYC/انتظار أصيلة
        setErrorCode(res.code ?? null);
        return;
      }
      if (!res.data?.booking) {
        setError("استجابة غير متوقعة من الخادم — حاول مجدداً");
        return;
      }
      // الخطوة ① تمت — pending/none بلا خصم. ننتقل لعرض السداد.
      setFlow({
        phase: "created",
        booking: { id: res.data.booking.id, quote: res.data.quote },
      });
      setSuccess(null);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  const payNow = async () => {
    if (flow.phase !== "created") return;
    const booking = flow.booking;
    setFlow({ phase: "paying", booking });
    setError(null);
    try {
      const res = await apiSend<{ charge: number; walletBalance: number }>(
        `/api/bookings/${booking.id}/pay`,
        "POST"
      );
      if (!res.ok) {
        setError(res.error || "تعذّر إتمام السداد — حاول مجدداً");
        setErrorCode(res.code ?? null);
        setFlow({ phase: "created", booking });
        return;
      }
      if (!res.data) {
        setError("استجابة غير متوقعة من الخادم — حاول مجدداً");
        setFlow({ phase: "created", booking });
        return;
      }
      // الخطوة ② تمت — confirmed/held + عقد مسودة
      setFlow({
        phase: "paid",
        booking,
        charge: res.data.charge,
        walletBalance: res.data.walletBalance,
      });
      onBookingCreated(res.data.walletBalance);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
      setFlow({ phase: "created", booking });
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
      const res = await apiSend<unknown>("/api/bookings/cart/items", "POST", {
        productId: product.id,
        startDate,
        endDate,
        size: size || null,
        color: color || null,
      });
      if (!res.ok) {
        setError(res.error || "تعذّر إضافة العنصر للسلة — حاول مجدداً");
        setErrorCode(res.code ?? null);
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
      const res = await apiSend<unknown>("/api/bookings/waitlist", "POST", {
        productId: product.id,
        preferredStart: startDate,
      });
      if (!res.ok) {
        setError(res.error || "تعذّر الانضمام لقائمة الانتظار");
        return;
      }
      setFlow({ phase: "waitlisted" });
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setSubmitting(false);
    }
  };

  // ═══ حالة: تم السداد والاعتماد ═══
  if (flow.phase === "paid") {
    const { charge, walletBalance, booking } = flow;
    return (
      <PaidConfirmation
        productNameAr={product.nameAr}
        charge={charge}
        walletBalance={walletBalance}
        quote={booking.quote}
        onGoBookings={onGoBookings}
        onClose={onClose}
      />
    );
  }

  // ═══ حالة: الحجز أُنشئ — عرض السداد ═══
  if (flow.phase === "created" || flow.phase === "paying") {
    return (
      <PayScreen
        product={product}
        quote={flow.booking.quote}
        paying={flow.phase === "paying"}
        user={user}
        error={error}
        onPayNow={() => void payNow()}
        onReset={resetFlow}
      />
    );
  }

  // ═══ الحالة الافتراضية: نموذج الحجز (عرض خالص في ./product-dialog/) ═══
  return (
    <BookingFormScreen
      product={product}
      user={user}
      startDate={startDate}
      setStartDate={setStartDate}
      endDate={endDate}
      setEndDate={setEndDate}
      size={size}
      setSize={setSize}
      color={color}
      setColor={setColor}
      notes={notes}
      setNotes={setNotes}
      feePayer={feePayer}
      setFeePayer={setFeePayer}
      recurrence={recurrence}
      setRecurrence={setRecurrence}
      cycles={cycles}
      setCycles={setCycles}
      autoRenew={autoRenew}
      setAutoRenew={setAutoRenew}
      recurring={recurring}
      cycleDays={cycleDays}
      derivedEnd={derivedEnd}
      days={days}
      total={total}
      depositPreview={depositPreview}
      chargePreview={chargePreview}
      insufficient={insufficient}
      cyclePrice={cyclePrice}
      projectedRental={projectedRental}
      waitlisted={flow.phase === "waitlisted"}
      submitting={submitting}
      addingToCart={addingToCart}
      error={error}
      errorCode={errorCode}
      success={success}
      productReviews={productReviews}
      recommendations={recommendations}
      onSubmit={(e) => void submit(e)}
      onAddToCart={() => void addToCart()}
      onJoinWaitlist={() => void joinWaitlist()}
      onWishlistToggle={onWishlistToggle}
      wishlistBusy={wishlistBusy}
      onGoCart={onGoCart}
      onGoIdentity={onGoIdentity}
      onClose={onClose}
    />
  );
}
