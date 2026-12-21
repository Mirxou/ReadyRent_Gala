// ═══════════════════════════════════════════════════════════════
// STANDARD — نواة إنشاء الحجز الموحّدة (تعويض من التطبيق القديم)
// تدمج منطق القديم الكامل مع تحسينات الجديد:
//   من القديم: حد الاشتراك، التأمين، الخدمات الإضافية، الكمية،
//              فحص التعارض بحدود مفتوحة (تسليم نفس اليوم)، عقد تلقائي
//   من الجديد: إشعار فوري، عرض الوديعة (quote)، توجيه لقائمة الانتظار
// تُستدعى من: POST /api/bookings + إخراج السلة (cart checkout).
// ═══════════════════════════════════════════════════════════════
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { formatDZD } from "@/lib/payments/dzd";
import { canManageVendorArea } from "@/lib/roles";
import { computeDepositHeld, computeServiceFee, countDays, normalizeFeePayer, RECURRENCE_CYCLE_DAYS, MAX_CYCLES, renterFeeShareOf } from "@/lib/payments/escrow";
import { shiftDate } from "@/lib/date";
import { ensureContract } from "@/lib/bookings/booking-core";
import { isKycVerified, KYC_REQUIRED_CODE, KYC_REQUIRED_ERROR } from "@/lib/kyc/kyc-gate";


// ── الكراء المتكرر (درس PayRent) — المعرفات في escrow.ts (رياضيات خالصة) ──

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
  /** الكراء المتكرر (درس PayRent) — none/weekly/monthly */
  recurrence?: "none" | "weekly" | "monthly";
  /** عدد الدورات المتعاقدة (1-12) — الدورة الأولى تسدد فوراً والبقية تجديدات */
  cycles?: number;
  /** تحصيل الدورات التالية تلقائياً من المحفظة عند نهاية الدورة */
  autoRenew?: boolean;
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
        /** الكراء المتكرر (درس PayRent) */
        recurrence: "none" | "weekly" | "monthly";
        cycles: number;
        cyclePrice: number;
        projectedRental: number;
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


// قفل المنتج — سباق إنشاء الحجز: فحص التعارض (count) والإنشاء (create)
// تسلسلان لكل منتج داخل النسخة الواحدة (نفس مبدأ withBookingLock في
// booking-core؛ الاستحواذ الذرّي عبر SQLite كاتب وحيد يحكم عبر النسخ).
const productLocks = new Map<string, Promise<void>>();

function withProductLock<T>(productId: string, fn: () => Promise<T>): Promise<T> {
  const prev = productLocks.get(productId) ?? Promise.resolve();
  const task = prev.catch(() => undefined).then(fn);
  const chained = task.then(
    () => undefined,
    () => undefined
  );
  productLocks.set(productId, chained);
  void chained.then(() => {
    if (productLocks.get(productId) === chained) productLocks.delete(productId);
  });
  return task;
}

/** إنشاء حجز pending/none بلا أي حركة مالية — السداد خطوة منفصلة. */
async function createBookingCoreInner(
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
  if (isNaN(start.getTime()) || !/\d{4}-\d{2}-\d{2}/.test(input.startDate)) {
    return { ok: false, status: 400, error: "تاريخ البداية غير صالح" };
  }

  // ── الكراء المتكرر: وضع الدورة (درس PayRent — أوضاع أسبوعية/شهرية) ──
  // في الوضع المتكرر الخادم هو مصدر الحقيقة: تاريخ النهاية يُشتق إلزامياً
  // من طول الدورة (7 أو 30 يوماً) ولا يقبل قيمة العميل — منع التلاعب
  // بالسعر عبر تواريخ مخصصة في العقد المتكرر.
  const recurrence: "none" | "weekly" | "monthly" =
    input.recurrence === "weekly" || input.recurrence === "monthly"
      ? input.recurrence
      : "none";
  const rawCycles = Number.isInteger(input.cycles) ? (input.cycles as number) : 1;
  const cycles =
    recurrence === "none"
      ? 1
      : Math.min(MAX_CYCLES, Math.max(1, rawCycles));
  const autoRenew = recurrence !== "none" && input.autoRenew === true;

  const cycleDays = recurrence === "none" ? 0 : RECURRENCE_CYCLE_DAYS[recurrence];
  const effectiveEndDate =
    recurrence === "none" ? input.endDate : shiftDate(input.startDate, cycleDays);

  const end = new Date(`${effectiveEndDate}T00:00:00`);
  if (isNaN(end.getTime()) || end < start) {
    return {
      ok: false,
      status: 400,
      error: "تواريخ غير صالحة — تاريخ النهاية يجب أن يكون بعد البداية",
    };
  }

  // ── بوابة KYC (15-KYC-KYB-ACTIVATION) ──
  // الحجز تعاقد مالي: هوية موثّقة شرط مسبق (روح 05-01 + درس Airbnb/HURR
  // «توثيق قبل الإعارة»). الاستثناء الوحيد: بائع يدير حجزًا نيابة عن متجره.
  const kycOk = await isKycVerified(input.userId);
  if (!kycOk) {
    const user = await db.user.findUnique({
      where: { id: input.userId },
      select: { role: true },
    });
    if (!canManageVendorArea(user?.role)) {
      return {
        ok: false,
        status: 403,
        code: KYC_REQUIRED_CODE,
        error: KYC_REQUIRED_ERROR,
      };
    }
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
      startDate: { lt: effectiveEndDate },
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
  // كراء الدورة الواحدة (بلا وديعة/تأمين) — أساس تسعير التجديدات
  const cyclePrice = recurrence === "none" ? 0 : totalPrice;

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
  const feePayer = normalizeFeePayer(input.feePayer); // الافتراضي التاريخي: المؤجر يتحمّل العمولة

  const vendorProfileForFee = await db.vendor.findFirst({
    where: { products: { some: { id: product.id } } },
    select: { commissionRate: true },
  });
  const rentPortion = product.pricePerDay * days * quantity;
  const serviceFee = computeServiceFee(rentPortion, vendorProfileForFee?.commissionRate);
  // حصة المستأجر تُحصّل وقت السداد (خارج الضمان — رسم خدمة غير قابلة للاسترداد)
  const renterFeeShare = renterFeeShareOf(feePayer, serviceFee);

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
      endDate: effectiveEndDate,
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
      // ── الكراء المتكرر (درس PayRent) ──
      recurrence,
      renewalsLeft: Math.max(0, cycles - 1),
      cyclePrice,
      autoRenew,
    },
  });

  // ── مسودة عقد فورية (من القديم) — والدفع يعيد استخدامها ──
  await ensureContract(booking.id).catch((e) => logger.error("ensureContract failed for " + booking.id, e instanceof Error ? e.message : String(e)));

  await db.notification
    .create({
      data: {
        userId: input.userId,
        type: "booking",
        title: "تم استلام طلب الحجز",
        message:
          recurrence !== "none"
            ? `كراء متكرر «${booking.productName ?? "منتج"}» — ${cycles} ${
              recurrence === "weekly" ? "دورات أسبوعية" : "دورات شهرية"
            } بـ ${formatDZD(cyclePrice)} للدورة (الأولى: ${days} يوماً — ${formatDZD(totalPrice)})${
              autoRenew ? " — التجديد تلقائي من المحفظة" : ""
            }. أكمل السداد لتأكيده.`
            : `حجز «${booking.productName ?? "منتج"}» لمدة ${days} يوم بقيمة ${formatDZD(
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
      // ── الكراء المتكرر (درس PayRent) ──
      recurrence,
      cycles,
      cyclePrice,
      /** إجمالي الكراء المتوقع عبر الدورات المتعاقدة (الوديعة/التأمين خارجَه) */
      projectedRental: recurrence === "none" ? rentPortion : cyclePrice * cycles,
    },
  };
}

/**
 * الغلاف المُصدَّر — يقتنص قفل المنتج حول فحص التعارض والإنشاء معاً:
 * طلبان متزامنان لنفس النافذة يقرآن count=0 كليهما بدون القفل فينشأ
 * حجزان pending مزدوجان (TOCTOU). بالقفل: الفائز ينشئ، والخاسر يقرأ
 * التعارض الجديد فيصل إلى 409 DATE_CONFLICT نظيفاً.
 */
export async function createBookingCore(
  input: CreateBookingInput
): Promise<CreateBookingResult> {
  const owned = await db.product.findUnique({
    where: { id: input.productId },
    select: { id: true },
  });
  if (!owned) {
    // المنتج مفقود — دع المسار الداخلي يعيد 404 المنتظمة (رسالة موحدة)
    return createBookingCoreInner(input);
  }
  return withProductLock(input.productId, () => createBookingCoreInner(input));
}
