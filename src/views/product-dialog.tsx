"use client";

import React, { useMemo, useState } from "react";
import {
  BadgeCheck,
  CalendarDays,
  Crown,
  Heart,
  Loader2,
  MapPin,
  ShieldCheck,
  Star,
  AlertCircle,
  CheckCircle2,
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
}

function todayISO(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

/**
 * Thin wrapper: renders the dialog shell and mounts a keyed body so all
 * form state resets naturally when a different product opens.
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
}: Omit<ProductDialogProps, "product"> & {
  // The wrapper above only mounts this body when product exists — narrowed here
  // so every usage (including async closures) is typed non-null.
  product: CatalogProduct;
}) {
  const [startDate, setStartDate] = useState(todayISO(1));
  const [endDate, setEndDate] = useState(todayISO(3));
  const [size, setSize] = useState("");
  const [color, setColor] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const days = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const s = new Date(`${startDate}T00:00:00`).getTime();
    const e = new Date(`${endDate}T00:00:00`).getTime();
    if (isNaN(s) || isNaN(e) || e < s) return 0;
    return Math.round((e - s) / 86_400_000) + 1;
  }, [startDate, endDate]);

  const total = product.pricePerDay * Math.max(0, days);
  const sizes = product.sizeOptions as string[];
  const colors = product.colorOptions as string[];
  const insufficient = user
    ? user.walletBalance < total && product.listingType === "rental"
    : false;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!user) {
      onRequireLogin();
      return;
    }
    if (product.listingType !== "rental") {
      setError("البيع المباشر قيد التفعيل — تواصل مع البائع");
      return;
    }
    if (days <= 0) {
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
          endDate,
          size: size || null,
          color: color || null,
          notes: notes || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر إنشاء الحجز — حاول مجدداً");
        return;
      }
      setSuccess(
        `تم إنشاء الحجز بنجاح واحتجاز ${formatDZD(data.booking.totalPrice)} في الضمان`
      );
      onBookingCreated(data.walletBalance);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <DialogHeader className="text-right">
        <DialogTitle className="text-lg font-black tracking-tight text-sovereign-gold">
          {product.nameAr}
        </DialogTitle>
        <DialogDescription className="text-xs leading-relaxed text-white/50">
          {product.description ?? "منتج سيادي موثّق عبر منصة STANDARD.Rent"}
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
              required
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white focus-visible:ring-sovereign-gold"
            />
          </div>
        </div>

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
          <div className="flex items-center justify-between text-xs font-bold text-white/60">
            <span className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-sovereign-gold" />
              عدد الأيام
            </span>
            <span className="text-white">{days || "—"}</span>
          </div>
          <div className="flex items-center justify-between text-xs font-bold text-white/60">
            <span>السعر لكل يوم</span>
            <span className="text-white">{formatDZD(product.pricePerDay)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-white/5 pt-2 text-sm font-black">
            <span className="text-white/80">الإجمالي المحتجز في الضمان</span>
            <span className="text-sovereign-gold">{formatDZD(total)}</span>
          </div>
          {product.listingType === "rental" && (
            <p className="text-[10px] leading-relaxed text-white/40">
              وديعة العناية: {formatDZD(product.depositAmount)} (تُسترد عند سلامة
              الإرجاع) — المبلغ يبقى محتجزاً في ضمان المنصة حتى إتمام الإيجار.
            </p>
          )}
        </div>

        {insufficient && !success && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            <p className="text-xs font-bold leading-relaxed text-amber-300">
              رصيد محفظتك {formatDZD(user!.walletBalance)} لا يكفي لهذا الحجز.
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
            {user ? "تأكيد الحجز" : "سجّل الدخول للحجز"}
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
      </form>

      {success && (
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-full border border-sovereign-gold/40 py-3 text-[11px] font-black text-sovereign-gold transition hover:bg-sovereign-gold/10"
        >
          إغلاق ومتابعة التصفح
        </button>
      )}
    </>
  );
}

