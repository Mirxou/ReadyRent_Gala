// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — نواة إنشاء الحجز الموحّدة (تعويض من التطبيق القديم)
// تدمج منطق القديم الكامل مع تحسينات الجديد:
//   من القديم: حد الاشتراك، التأمين، الخدمات الإضافية، الكمية،
//              فحص التعارض بحدود مفتوحة (تسليم نفس اليوم)، عقد تلقائي
//   من الجديد: إشعار فوري، عرض الوديعة (quote)، توجيه لقائمة الانتظار
// تُستدعى من: POST /api/bookings + إخراج السلة (cart checkout).
// ═══════════════════════════════════════════════════════════════
import { db } from "@/lib/db";
import { computeDepositHeld, countDays } from "@/lib/escrow";
import { ensureContract } from "@/lib/booking-core";

const DZD = (n: number) => `${n.toLocaleString("ar-DZ")} دج`;

export interface CreateBookingInput {
  userId: string;
  productId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  quantity?: number;
  size?: string | null;
  color?: string | null;
  notes?: string | null;
  hasInsurance?: boolean;
  insurancePlanId?: string | null;
  extraServices?: string[];
  /** خيار «من يدفع رسوم الخدمة» (درس RentSpree) — vendor/renter/split */
  feePayer?: "vendor" | "renter" | "split";
}

export type CreateBookingResult =
  | {
      ok: true;
      booking: {
        id: string;
        productName: string | null;
        totalPrice: number;
        status: string;
        escrowStatus: string;
        hasInsurance: boolean;
        quantity: number;
      };
      quote: {
        days: number;
        rent: number;
        insuranceFee: number;
        deposit: number;
        charge: number;
        /** عمولة خدمة المنصة (10% افتراضياً) ومَن يتحمّلها — شفافية كاملة */
        serviceFee: number;
        feePayer: "vendor" | "renter" | "split";
        renterFeeShare: number;
      };
    }
  | { ok: false; status: number; error: string; code?: string };

/** حد حجوزات خطة المستخدم (حرفي من القديم — حماية الإيراد). */
async function checkSubscriptionLimit(
  userId: string
): Promise<{ allowed: boolean; planName?: string; limit?: number } | "SKIP"> {
  try {
    const activeSub = await db.userSubscription.findFirst({
      where: { userId, status: "active" },
      include: { plan: true },
      orderBy: { createdAt: "desc" },
    });

    const now = new Date();
    const subIsActive =
      !!activeSub && (!activeSub.endDate || activeSub.endDate > now);

    let planLimit: number;
    let periodStart: Date;
    let planName: string;

    if (subIsActive && activeSub) {
      planLimit = activeSub.plan.bookingsLimit; // -1 = غير محدود
      periodStart = activeSub.startDate;
      planName = activeSub.plan.nameAr || activeSub.plan.planId;
    } else {
      const freePlan = await db.subscriptionPlan.findUnique({
        where: { planId: "free" },
        select: { bookingsLimit: true },
      });
      planLimit = freePlan?.bookingsLimit ?? 3;
      periodStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      planName = "المجانية";
    }

    if (planLimit === -1) return { allowed: true };

    const bookingsUsed = await db.booking.count({
      where: { userId, createdAt: { gte: periodStart } },
    });

    if (bookingsUsed >= planLimit) {
      return { allowed: false, planName, limit: planLimit };
    }
    return { allowed: true };
  } catch {
    // عدم توفر بيانات الاشتراك لا يمنع الحجز (تسامح مقصود في التطبيق الجديد)
    return "SKIP";
  }
}

/** إنشاء حجز pending/none بلا أي حركة مالية — السداد خطوة منفصلة. */
export async function createBookingCore(
  input: CreateBookingInput
): Promise<CreateBookingResult> {
  const quantity =
    Number.isInteger(input.quantity) && (input.quantity ?? 0) > 0
      ? (input.quantity as number)
      : 1;

  if (!input.productId || !input.startDate || !input.endDate) {
    return {
      ok: false,
      status: 400,
      error: "بيانات الحجز ناقصة (المنتج والتواريخ مطلوبة)",
    };
  }

  const start = new Date(`${input.startDate}T00:00:00`);
  const end = new Date(`${input.endDate}T00:00:00`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
    return {
      ok: false,
      status: 400,
      error: "تواريخ غير صالحة — تاريخ النهاية يجب أن يكون بعد البداية",
    };
  }

  // ── حد الاشتراك (من القديم) ──
  const limitCheck = await checkSubscriptionLimit(input.userId);
  if (limitCheck !== "SKIP" && !limitCheck.allowed) {
    return {
      ok: false,
      status: 403,
      code: "SUBSCRIPTION_LIMIT",
      error: `وصلت لحد حجوزات خطة «${limitCheck.planName}» (${limitCheck.limit} حجزاً). للرفع من الحد، انتقل إلى الخطط.`,
    };
  }

  const product = await db.product.findUnique({
    where: { id: input.productId },
    select: {
      id: true,
      nameAr: true,
      name: true,
      primaryImage: true,
      isAvailable: true,
      pricePerDay: true,
      depositAmount: true,
    },
  });
  if (!product) {
    return { ok: false, status: 404, error: "المنتج غير موجود" };
  }
  if (!product.isAvailable) {
    return {
      ok: false,
      status: 409,
      code: "UNAVAILABLE",
      error: "المنتج غير متاح حالياً — انضم لقائمة الانتظار",
    };
  }

  // ── فحص التعارض بحدود مفتوحة (منطق القديم: تسليم واستلام نفس اليوم مسموح) ──
  const conflicting = await db.booking.count({
    where: {
      productId: product.id,
      status: { in: ["pending", "confirmed", "active"] },
      startDate: { lt: input.endDate },
      endDate: { gt: input.startDate },
    },
  });
  if (conflicting > 0) {
    return {
      ok: false,
      status: 409,
      code: "DATE_CONFLICT",
      error:
        "المنتج محجوز مسبقاً ضمن هذه التواريخ — اختر تواريخ أخرى أو انضم لقائمة الانتظار",
    };
  }

  // ── سعر خادمي بالغ الأسبقية (الكمية من القديم) ──
  if (product.pricePerDay == null || product.pricePerDay < 0) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PRICE",
      error: "تسعير المنتج غير صالح",
    };
  }

  const days = countDays(start, end);
  let totalPrice = product.pricePerDay * days * quantity;

  // ── التأمين (من القديم: خطة صريحة أو الأرخص تلقائياً) ──
  let insuranceFee = 0;
  let insuranceApplied = false;
  if (input.hasInsurance) {
    let insurancePlan = null;
    if (input.insurancePlanId) {
      insurancePlan = await db.insurancePlan.findFirst({
        where: { id: input.insurancePlanId, isActive: true },
        select: { id: true, price: true, nameAr: true },
      });
      if (!insurancePlan) {
        return {
          ok: false,
          status: 400,
          code: "INVALID_INSURANCE_PLAN",
          error: "خطة التأمين المختارة غير موجودة أو غير مفعلة",
        };
      }
    } else {
      insurancePlan = await db.insurancePlan.findFirst({
        where: { isActive: true },
        orderBy: { price: "asc" },
        select: { id: true, price: true, nameAr: true },
      });
    }
    if (insurancePlan) {
      insuranceFee = insurancePlan.price;
      totalPrice += insuranceFee;
      insuranceApplied = true;
    }
  }

  const deposit = computeDepositHeld(product.depositAmount, totalPrice);

  // ── خيار «من يدفع رسوم الخدمة» (درس RentSpree) ──
  // العمولة المرجعية: نسبة البائع أو 10% (نفس منطق التحرير) — تُعرض
  // للطرفين في الواجهة قبل السداد (شفافية Vinted/Wise).
  const feePayer: "vendor" | "renter" | "split" =
    input.feePayer === "renter" || input.feePayer === "split"
      ? input.feePayer
      : "vendor"; // الافتراضي التاريخي: المؤجر يتحمّل العمولة

  const vendorProfileForFee = await db.vendor.findFirst({
    where: { products: { some: { id: product.id } } },
    select: { commissionRate: true },
  });
  const commissionRate = vendorProfileForFee?.commissionRate ?? 10;
  const rentPortion = product.pricePerDay * days * quantity;
  const serviceFee = Math.round((rentPortion * commissionRate) / 100);
  // حصة المستأجر تُحصّل وقت السداد (خارج الضمان — رسم خدمة غير قابلة للاسترداد)
  const renterFeeShare =
    feePayer === "renter" ? serviceFee : feePayer === "split" ? Math.round(serviceFee / 2) : 0;

  const extraServicesJson = JSON.stringify(
    Array.isArray(input.extraServices) ? input.extraServices.slice(0, 12) : []
  );

  const booking = await db.booking.create({
    data: {
      userId: input.userId,
      productId: product.id,
      productName: product.nameAr ?? product.name ?? null,
      productImage: product.primaryImage,
      startDate: input.startDate,
      endDate: input.endDate,
      totalPrice,
      status: "pending",
      escrowStatus: "none",
      hasInsurance: insuranceApplied,
      extraServices: extraServicesJson,
      quantity,
      size: input.size || null,
      color: input.color || null,
      notes: input.notes?.slice(0, 500) ?? null,
      feePayer,
    },
  });

  // ── مسودة عقد فورية (من القديم) — والدفع يعيد استخدامها ──
  await ensureContract(booking.id).catch(() => null);

  await db.notification
    .create({
      data: {
        userId: input.userId,
        type: "booking",
        title: "تم استلام طلب الحجز",
        message: `حجز «${booking.productName ?? "منتج"}» لمدة ${days} يوم بقيمة ${DZD(
          totalPrice
        )}${insuranceApplied ? " (شامل التأمين)" : ""} — أكمل السداد من المحفظة لتأكيده.`,
      },
    })
    .catch(() => null);

  return {
    ok: true,
    booking: {
      id: booking.id,
      productName: booking.productName,
      totalPrice: booking.totalPrice,
      status: booking.status,
      escrowStatus: booking.escrowStatus,
      hasInsurance: booking.hasInsurance,
      quantity: booking.quantity,
    },
    quote: {
      days,
      rent: rentPortion,
      insuranceFee,
      deposit,
      charge: totalPrice + deposit,
      serviceFee,
      feePayer,
      renterFeeShare,
    },
  };
}
