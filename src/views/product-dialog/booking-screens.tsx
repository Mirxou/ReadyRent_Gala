// ═══════════════════════════════════════════════════════════════
// شاشتا رحلة الحجز المستخرجتان من product-dialog (اصطلاح views/<name>/):
// — PaidConfirmation: تم السداد والاعتماد (ضمان + مسودة عقد)
// — PayScreen: الحجز أُنشئ بانتظار السداد من المحفظة
// الرحلة نفسها (اتحاد FlowPhase) تبقى في product-dialog — الشاشات عرض
// خالص تقرأ ما يمرَّر إليها ولا تملك حالة جلب.
// ═══════════════════════════════════════════════════════════════

"use client";

import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  CreditCard,
  Loader2,
  Repeat,
} from "lucide-react";
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatDZD } from "@/lib/payments/dzd";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { TransactionShield } from "@/shared/components/sovereign/transaction-shield";
import type { CatalogProduct, SessionUser } from "../types";

type BookingQuote = {
  days: number;
  rent: number;
  deposit: number;
  charge: number;
  renterFeeShare?: number | null;
  recurrence?: string | null;
  cycles?: number | null;
  cyclePrice?: number | null;
};

export interface PaidConfirmationProps {
  productNameAr: string;
  charge: number;
  walletBalance: number;
  quote: BookingQuote;
  onGoBookings: () => void;
  onClose: () => void;
}

/** ═══ حالة: تم السداد والاعتماد ═══ */
export function PaidConfirmation({
  productNameAr,
  charge,
  walletBalance,
  quote,
  onGoBookings,
  onClose,
}: PaidConfirmationProps) {
  return (
    <>
      <DialogHeader className="text-right">
        <DialogTitle className="flex items-center gap-2 text-lg font-black tracking-tight text-sovereign-gold">
          <CheckCircle2 className="h-5 w-5" />
          تم تأكيد الحجز
        </DialogTitle>
        <DialogDescription className="text-xs leading-relaxed text-white/50">
          حجز «{productNameAr}» مؤكد الآن — المبلغ محتجز في ضمان المنصة ومسودة عقدك
          جاهزة للتوقيع.
        </DialogDescription>
      </DialogHeader>
      <div className="mt-4 space-y-3 rounded-[24px] border border-sovereign-gold/15 bg-sovereign-gold/[0.04] p-4 text-xs font-bold text-white/60">
        <div className="flex items-center justify-between">
          <span>المحتجز في الضمان</span>
          <span className="font-black text-sovereign-gold">{formatDZD(charge)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>رصيد محفظتك بعد السداد</span>
          <span className="text-white">{formatDZD(walletBalance)}</span>
        </div>
        <div className="flex items-center justify-between border-t border-white/5 pt-2">
          <span>الوديعة</span>
          <span className="text-white/60">تُسترد إلى محفظتك عند سلامة الإرجاع</span>
        </div>
        {/* الكراء المتكرر: الإجمالي المتوقع عبر الدورات (درس PayRent) */}
        {quote.recurrence &&
          quote.recurrence !== "none" &&
          quote.cycles &&
          quote.cyclePrice != null && (
            <div className="flex items-center justify-between border-t border-white/5 pt-2">
              <span className="flex items-center gap-2">
                <Repeat className="h-3.5 w-3.5 text-sovereign-gold" />
                عقد متكرر
              </span>
              <span className="font-black text-sovereign-gold">
                {quote.cycles} دورة × {formatDZD(quote.cyclePrice)} — الدورة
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

export interface PayScreenProps {
  product: CatalogProduct;
  quote: BookingQuote;
  paying: boolean;
  user: SessionUser | null;
  error: string | null;
  onPayNow: () => void;
  onReset: () => void;
}

/** ═══ حالة: الحجز أُنشئ — عرض السداد ═══ */
export function PayScreen({
  product,
  quote: q,
  paying,
  user,
  error,
  onPayNow,
  onReset,
}: PayScreenProps) {
  const insufficient =
    !!user && user.walletBalance < q.charge + (q.renterFeeShare ?? 0);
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
            className={cn(insufficient ? "text-red-300" : "text-white")}
          >
            {formatDZD(user?.walletBalance ?? 0)}
          </span>
        </div>
      </div>

      {insufficient && (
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
          disabled={paying || insufficient}
          onClick={onPayNow}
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
          onClick={onReset}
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
