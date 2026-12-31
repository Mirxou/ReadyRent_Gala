// ═══════════════════════════════════════════════════════════════
// STANDARD — محرك دورة حياة الحجز (المصدر الموحّد الوحيد)
// نقل حرفي لمنطق التطبيق القديم + تحسينات مقصودة موثّقة:
//   • السداد عبر المحفظة بديلاً عن Chargily (نفس الحالة النهائية)
//   • استرداد الوديعة إلى المحفظة عند التحرير/الإلغاء (سكك المحفظة)
//   • سلسلة الانتقال صالحـة للبائع صاحب المنتج أيضاً (إصلاح قديم)
// كل مسارات API ومسار لوحة البائع تستدعي هذه الدوال — لا ازدواجية.
// ═══════════════════════════════════════════════════════════════
import { formatDZD } from "@/lib/dzd";
import { WALLET_INSUFFICIENT, ESCROW_ALREADY_SETTLED, BOOKING_NOT_PAYABLE, isWalletInsufficient, isEscrowAlreadySettled, isBookingNotPayable } from "@/lib/bookings/sentinels";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { db } from "@/lib/db";
import { createKeyedLock } from "@/lib/keyed-lock";
import { Prisma, Contract } from "@prisma/client";
import type { FeePayer } from "@/lib/payments/escrow";
import { resolveBookingAccess } from "@/lib/bookings/booking-access";
import { BOOKING_STATUS_LABELS_AR } from "@/lib/status-labels";
import { recomputeTrustScore } from "@/lib/trust-score";
import {
  canTransition,
  canCancel,
  canRelease,
  RELEASE_ELIGIBLE_STATUSES,
  ACTIVE_DISPUTE_STATUSES,
} from "@/lib/bookings/state-machines";
import {
  computeDepositHeld,
  computeRefundPolicy,
  computeServiceFee,
  effectiveCommissionRate,
  normalizeFeePayer,
  renterFeeShareOf,
  vendorCommissionDue,
  computeLateFeePerDay,
  LATE_FEE_DAILY_RATE,
  computeAccruedLateFee,
  computeDepositReturn,
  daysLateFrom,
} from "@/lib/payments/escrow";
import {
  RECURRENCE_CYCLE_DAYS,
} from "@/lib/payments/escrow";
import { shiftDate, algiersTodayISO } from "@/lib/date";
import { postMoneyEvent } from "@/lib/money/post-money-event";
import { splitBundleNet, type BundleSplitResult } from "@/lib/bundles/payout-split";
import {
  generateContractTerms,
  computeContractHash,
} from "@/lib/bookings/contract-terms";

// ═══ CI-SLOW-IO (CI-FIX) — ميزانية المعاملات المالية ═══
// الافتراضي في Prisma للمعاملات التفاعلية: maxWait=2000 وtimeout=5000.
// على CI (run 50475388964) فشل سباق السداد 5×متزامن كاملاً (0 فائز) لأن
// المعاملات المتزامنة تجاوزت maxWait/timeout على قرص الـrunner البطيء —
// والمستخدم الحقيقي على وسيط تخزين بطيء يمر بنفس المصير. رفع صريح:
// نفس فلسفة hardenSqlite (WAL + busy_timeout) — تحمّل IO بطيء، لا تغيير
// في الدلالات (الاستحواذ الذرّي updateMany هو حكم السباق الحقيقي).
const TX_BUDGET = { maxWait: 10_000, timeout: 20_000 } as const;

// ═══ SEC-RACE (CI-FIX) — قفل تسلسلي لكل حجز (سيادة أحادية النسخة) ═══
// الاستحواذ الذرّي (updateMany حيث pending/none) هو حكم السباق عبر
// النسخ المتعددة، لكن داخل النسخة الواحدة تتراكم المعاملات المتزامنة
// على قفل الكاتب الوحيد في SQLite فتنفد ميزانية maxWait/timeout فوق
// قبل أن يصل أي طلب إلى حكمه. القفل الداخلي يسلسل الوصول لكل حجز:
// الفائز ينفّذ بلا مزاحمة، والخاسرون يصلون إلى الحالة الجديدة فيقرؤون
// 400 نظيف. خريطة وعد قياسية بلا اعتماد خارجي — نفس مبدأ rate-limiter.
/** قفل الحجوزات — نسخة الوحدة من القفل المفتاحي المشترك (lib/keyed-lock). */
const withBookingLock = createKeyedLock();

/** بناء أطراف العقد + الشروط + البصمة (حرفي من القديم). */
async function buildContractForBooking(
  bookingId: string
): Promise<{ terms: string; hash: string; parties: string; snapshot: string } | null> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: {
      user: { select: { firstName: true, lastName: true, username: true, email: true, phone: true } },
      product: { select: { name: true, nameAr: true, description: true, vendorId: true, depositAmount: true } },
    },
  });
  if (!booking || !booking.user) return null;

  const product = booking.product;
  let vendorName = "STANDARD";
  let vendorEmail = "vendors@standardrent.dz";
  if (product?.vendorId) {
    const vendor = await db.vendor.findUnique({
      where: { id: product.vendorId },
      include: { user: { select: { email: true } } },
    });
    if (vendor) {
      vendorName = vendor.nameAr || vendor.name || vendorName;
      if (vendor.user?.email) vendorEmail = vendor.user.email;
    }
  }

  const renterName =
    [booking.user.firstName, booking.user.lastName]
      .filter(Boolean)
      .join(" ")
      .trim() || booking.user.username || booking.user.email;

  const payment = await db.payment.findFirst({
    where: { bookingId },
    orderBy: { createdAt: "desc" },
  });
  const depositAmount = payment ? Math.max(0, Number(payment.amount) - Number(booking.totalPrice)) : 0;

  const terms = generateContractTerms({
    renterName,
    renterEmail: booking.user.email,
    renterPhone: booking.user.phone ?? null,
    vendorName,
    vendorEmail,
    productName: booking.productName || product?.nameAr || product?.name || "منتج",
    productDescription: product?.description || null,
    startDate: booking.startDate ?? "",
    endDate: booking.endDate ?? "",
    totalPrice: Number(booking.totalPrice), // Number(): درع Phase L
    depositAmount,
  });

  const parties = JSON.stringify([
    { role: "renter", name: renterName, email: booking.user.email, signed: false },
    { role: "vendor", name: vendorName, email: vendorEmail, signed: false },
  ]);
  const snapshot = JSON.stringify({
    booking_id: booking.id,
    total_price: booking.totalPrice,
    deposit_amount: depositAmount,
    start_date: booking.startDate,
    end_date: booking.endDate,
    generated_at: new Date().toISOString(),
  });

  return {
    terms,
    hash: computeContractHash(terms, booking.id),
    parties,
    snapshot,
  };
}

/** إنشاء مسودة العقد لحجز (إن لم توجد) — يُستدعى عند السداد/التأكيد. */
export async function ensureContract(
  bookingId: string
): Promise<Contract | null> {
  const existing = await db.contract.findFirst({ where: { bookingId } });
  if (existing) return existing;
  const built = await buildContractForBooking(bookingId);
  if (!built) return null;
  return db.contract.create({
    data: {
      bookingId,
      status: "draft",
      terms: built.terms,
      contractHash: built.hash,
      parties: built.parties,
      snapshot: built.snapshot,
    },
  });
}

// ── 1) السداد من المحفظة (بديل Chargily — نفس الحالة النهائية) ──

/** ناتج عملية السداد الموحّدة (النواة + غلاف HTTP). */
export type ChargeOutcome =
  | {
      ok: true;
      booking: { id: string; status: string; escrowStatus: string };
      charge: number;
      rent: number;
      deposit: number;
      renterFeeShare: number;
      serviceFee: number;
      feePayer: FeePayer;
      walletBalance: number;
      contractId: string | null;
    }
  | {
      ok: false;
      status: number;
      error: string;
      code?: string;
      charge?: number;
    };

/**
 * نواة السداد من المحفظة (userId → bookingId): pending/none →
 * confirmed/held + دفعة wallet + قيود محاسبية + عقد مسودة.
 * تُستدعى من مسار /pay ومن تجديد الكراء المتكرر (درس PayRent —
 * تحصيل الدورات الدورية منتج بحد ذاته) — لا منطق مالي مكرر.
 */
/** SEC-RACE (CI-FIX): المدخل العام للسداد — تحت قفل الحجز التسلسلي. */
export function chargeBookingFromWallet(
  userId: string,
  bookingId: string
): Promise<ChargeOutcome> {
  return withBookingLock(bookingId, () => chargeBookingFromWalletInner(userId, bookingId));
}

async function chargeBookingFromWalletInner(
  userId: string,
  bookingId: string
): Promise<ChargeOutcome> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: { product: { select: { id: true, nameAr: true, depositAmount: true, pricePerDay: true } } },
  });
  if (!booking) return { ok: false, status: 404, error: "الحجز غير موجود" };
  if (booking.userId !== userId)
    return { ok: false, status: 403, error: "غير مصرّح بالسداد عن هذا الحجز" };

  if (booking.status !== "pending" || booking.escrowStatus !== "none") {
    return {
      ok: false,
      status: 400,
      error: `حالة الحجز "${BOOKING_STATUS_LABELS_AR[booking.status] ?? booking.status}" لا تسمح بالسداد`,
    };
  }

  const payer = await db.user.findUnique({
    where: { id: userId },
    select: { walletBalance: true },
  });

  const rent = Number(booking.totalPrice); // Number(): درع Phase L (bigint على PG)
  const deposit = computeDepositHeld(Number(booking.product?.depositAmount ?? 0), rent);
  // حصة المستأجر من رسوم الخدمة (خيار RentSpree «من يدفع») — رسم
  // خدمة غير محتجز: يُحصّل خارج الضمان ويُقيَّد إيراد منصة فوراً.
  // يُعاد حسابها خادميّاً من نفس نسبة التحرير (اتساق لا ثقة للعميل).
  const feePayer = normalizeFeePayer(booking.feePayer);
  const vendorProfileForFee = booking.productId
    ? await db.vendor.findFirst({
        where: { products: { some: { id: booking.productId } } },
        select: { commissionRate: true },
      })
    : null;
  const serviceFee = computeServiceFee(Number(rent), vendorProfileForFee?.commissionRate);
  const commissionRate = effectiveCommissionRate(vendorProfileForFee?.commissionRate);
  const renterFeeShare = renterFeeShareOf(feePayer, serviceFee);

  const charge = Number(rent) + deposit;
  const totalDue = charge + renterFeeShare;

  try {
    // تسمية الدورة تُحسب قبل المعاملة (تُستعمل داخلها وخارجها في الإشعار)
    const cycleLabel =
      booking.recurrence !== "none"
        ? ` — دورة كراء متكرر (${booking.recurrence === "weekly" ? "أسبوعية" : "شهرية"})`
        : "";

    await db.$transaction(async (tx) => {
      // SEC-RACE (P0-2): استحواذ ذرّي على الحجز — نمط webhook/settle.ts نفسه.
      // الطلب الأول يربح الشرط (pending/none) وينفّذ الآثار المالية،
      // والطلبات المتزامنة (نفس المستأجر، سباق كامل HTTP) تكتشف count=0
      // وتنسحب بلا خصم ثانٍ ولا قيدَي دفع مزدوجين. المعاملة تتراجع كاملة.
      const claimed = await tx.booking.updateMany({
        where: { id: booking.id, status: "pending", escrowStatus: "none" },
        data: { status: "confirmed", escrowStatus: "held" },
      });
      if (claimed.count === 0) {
        throw new Error(BOOKING_NOT_PAYABLE);
      }

      const fresh = await tx.user.findUnique({
        where: { id: userId },
        select: { walletBalance: true },
      });
      if (!fresh || fresh.walletBalance < totalDue) {
        throw new Error(WALLET_INSUFFICIENT);
      }

      // B1: السداد حركتان حقيقيتان (كراء+وديعة، ثم حصة الرسوم إن وُجدت) —
      // كل حركة عبر سدّ المال الموحّد بنفس النوتة والمرجع حرفياً؛ الرصيد
      // السالب مستحيل الآن (MONEY_EVENT_NEGATIVE_BALANCE يتراجع بالمعاملة).
      await postMoneyEvent(tx, {
        userId,
        direction: "debit",
        amount: charge,
        transactionType: "EXPENDITURE",
        referenceId: booking.id,
        note: `سداد حجز «${booking.productName ?? "منتج"}»${cycleLabel} — كراء ${rent} دج + وديعة ${deposit} دج`,
      });

      const payment = await tx.payment.create({
        data: {
          userId,
          bookingId: booking.id,
          amount: charge,
          method: "wallet",
          status: "completed",
          escrowStatus: "held",
          requires3DSecure: false,
        },
      });

      // سجل ESCROW_HELD — توثيح احتجاز الضمان (بلا حركة رصيد جديدة)
      await tx.transaction.create({
        data: {
          userId,
          type: "ESCROW_HELD",
          amount: charge,
          referenceId: booking.id,
          note: `احتجاز ${charge} دج في الضمان لحجز «${booking.productName ?? "منتج"}»${cycleLabel}`,
        },
      });

      // حصة المستأجر من رسوم الخدمة — إيراد منصة فوري (خارج الضمان)
      if (renterFeeShare > 0) {
        await postMoneyEvent(tx, {
          userId,
          direction: "debit",
          amount: renterFeeShare,
          transactionType: "EXPENDITURE",
          referenceId: booking.id,
          note: `رسوم خدمة الحماية (حصة المستأجر — خيار «من يدفع الرسوم»: ${
            feePayer === "renter" ? "يتحمّلها المستأجر" : "مناصفة"
          })`,
          platformRevenue: {
            source: "commission_renter_share",
            amount: renterFeeShare,
            bookingId: booking.id,
            rate: commissionRate,
            note: `حصة المستأجر من عمولة الخدمة — feePayer=${feePayer}`,
          },
        });
      }

      return { payment };
    }, TX_BUDGET);

    // سياسة الإشعارات المالية (موثقة في AGENTS.md): best-effort خارج المعاملة —
    // الإشعار ليس مالاً؛ فشله لا يُبطل التسوية.
    await db.notification
      .create({
        data: {
          userId,
          type: "financial",
          title: "تم تأكيد الحجز",
          message: `تم سداد ${formatDZD(totalDue)} (كراء + وديعة${
            renterFeeShare > 0 ? ` + رسوم خدمة ${formatDZD(renterFeeShare)}` : ""
          }) واحتجاز ${formatDZD(charge)} في الضمان${cycleLabel} — مسودة عقدك جاهزة للتوقيع.`,
        },
      })
      .catch((e) => logger.error("notification failed for booking " + booking.id, errorMessage(e)));

    // توليد العقد خارج المعاملة (عملية قراءة صافية — آمنة)
    const contract = await ensureContract(booking.id).catch((e) => logger.error("ensureContract failed for " + booking.id, errorMessage(e)));

    return {
      ok: true,
      booking: {
        id: booking.id,
        status: "confirmed",
        escrowStatus: "held",
      },
      charge,
      rent: Number(rent), // Number(): درع Phase L
      deposit,
      renterFeeShare,
      serviceFee,
      feePayer,
      walletBalance: Number(payer?.walletBalance ?? 0) - Number(totalDue),
      contractId: contract?.id ?? null,
    };
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return {
        ok: false,
        status: 402,
        error: `رصيد المحفظة غير كافٍ — المطلوب ${formatDZD(totalDue)} (كراء + وديعة${
          renterFeeShare > 0 ? " + رسوم خدمة" : ""
        })`,
        code: "INSUFFICIENT_FUNDS",
        charge: totalDue,
      };
    }
    if (e instanceof Error && isBookingNotPayable(e)) {
      return {
        ok: false,
        status: 409,
        error: "الحجز غير قابل للسداد الآن — ربما سُدِّد أو غُيِّرت حالته للتو",
        code: "BOOKING_NOT_PAYABLE",
      };
    }
    logger.error("booking-core/charge", "chargeBookingFromWallet error:", { error: errorMessage(e) });
    return { ok: false, status: 500, error: "تعذّر إتمام السداد — حاول لاحقاً" };
  }
}

// ── 2ب) تجديد دورة الكراء المتكرر (درس PayRent) ──

/** ناتج عملية التجديد الموحّدة (تُستدعى من المسار + كنسة التجديد التلقائي). */
export type RenewOutcome =
  | {
      ok: true;
      renewal: {
        id: string;
        startDate: string;
        endDate: string;
        cyclePrice: number;
        status: string;
        escrowStatus: string;
        renewalsLeft: number;
      };
      payment: ChargeOutcome | null;
      /** true إذا اُنشئت الدورة ولم يُسدد بعد (رصيد غير كافٍ أو بلا chargeNow) */
      needsPayment: boolean;
    }
  | { ok: false; status: number; error: string; code?: string };

/**
 * تجديد كراء متكرر: ينشئ حجز الدورة التالية (pending/none) مرتبطاً
 * بسلسلة parentBookingId، وبنفس شروط العقد الأصلي (الكمية/المقاس/
 * اللون/خيار الرسوم) — بلا تأمين (تجديد = كراء صافٍ). إن طُلب
 * chargeNow وطلب المستأجر نفسه → سداد فوري من المحفظة عبر نواة
 * السداد نفسها (لا ازدواجية مالية).
 * ملاحظة العقد: حد الاشتراك لا يُفحص في التجديد — العقد المتكرر وُقّع
 * أصلاً على عدد دوراته (درس PayRent: التحصيل الدوري منتج بحد ذاته).
 */
export async function renewBookingCycle(
  userId: string,
  bookingId: string,
  opts: { chargeNow?: boolean } = {}
): Promise<RenewOutcome> {
  // قفل التسلسل لكل حجز أب — سباق مسار API والكنسة التلقائية ينتهي
  // بفائز واحد (نمط chargeBookingFromWallet نفسه)، وحارس التفرد
  // findFirst يعمل صحيحاً داخل القفل.
  return withBookingLock(bookingId, () =>
    renewBookingCycleInner(userId, bookingId, opts)
  );
}

async function renewBookingCycleInner(
  userId: string,
  bookingId: string,
  opts: { chargeNow?: boolean } = {}
): Promise<RenewOutcome> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: {
      product: {
        select: { id: true, nameAr: true, name: true, primaryImage: true, isAvailable: true, pricePerDay: true, depositAmount: true },
      },
    },
  });
  if (!booking) return { ok: false, status: 404, error: "الحجز غير موجود" };

  const authz = await resolveBookingAccess(userId, booking);
  if (!authz.allowed)
    return { ok: false, status: 403, error: "غير مصرّح بتجديد هذا الحجز" };

  // ضيق صريح بدل قصّ غير مُتحقَّق: القيم القادمة من القاعدة نصية —
  // إلا weekly/monthly فلا مفهرسة صالحة (لا none ولا شاذة)
  if (booking.recurrence !== "weekly" && booking.recurrence !== "monthly") {
    return {
      ok: false,
      status: 400,
      code: "RECURRENCE_REQUIRED",
      error: "هذا الحجز ليس كراءً متكرراً — وضع أسبوعي/شهري عند الحجز أولاً",
    };
  }
  if (booking.renewalsLeft <= 0) {
    return {
      ok: false,
      status: 400,
      code: "RENEWALS_EXHAUSTED",
      error: "استُهلكت كل دورات العقد المتكرر المتعاقد عليها",
    };
  }
  // حارس التفرد: دورة تالية واحدة لكل دورة حالية (منع الازدواج عبر
  // مسار الـ API والكنسة التلقائية معاً)
  const existingChild = await db.booking.findFirst({
    where: { parentBookingId: booking.id },
    select: { id: true },
  });
  if (existingChild) {
    return {
      ok: false,
      status: 409,
      code: "RENEWAL_EXISTS",
      error: "دورة التجديد التالية موجودة أصلاً لهذا الحجز",
    };
  }
  if (!booking.product || !booking.product.isAvailable) {
    return {
      ok: false,
      status: 409,
      code: "UNAVAILABLE",
      error: "المنتج غير متاح حالياً — لا يمكن تجديد الكراء",
    };
  }
  if (
    booking.status !== "confirmed" &&
    booking.status !== "active" &&
    booking.status !== "completed"
  ) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_STATUS",
      error: `حالة الحجز "${BOOKING_STATUS_LABELS_AR[booking.status] ?? booking.status}" لا تسمح بالتجديد — العقد جارٍ أو مكتمل فقط`,
    };
  }

  const cycleDays = RECURRENCE_CYCLE_DAYS[booking.recurrence];
  // بداية الدورة التالية: نهاية الحالية (أو اليوم إن تأخرت — الحتمية
  // من بيانات الحجز لا من ساعة العميل). PHASE-D2: "اليوم" تقويم
  // الجزائر (algiersTodayISO) لا UTC — من يتأخر عن نهاية دوره
  // قبل منتصف ليل غرينتش لا يفلت من بدء دورته التالية اليوم.
  const todayStr = algiersTodayISO();
  const nextStart = booking.endDate && booking.endDate > todayStr ? booking.endDate : todayStr;
  const nextEnd = shiftDate(nextStart, cycleDays);

  // فحص التعارض لنافذة الدورة التالية (نفس حدود الحجز العادي)
  const conflicting = await db.booking.count({
    where: {
      productId: booking.product.id,
      status: { in: ["pending", "confirmed", "active"] },
      startDate: { lt: nextEnd },
      endDate: { gt: nextStart },
    },
  });
  if (conflicting > 0) {
    return {
      ok: false,
      status: 409,
      code: "DATE_CONFLICT",
      error: "المنتج محجوز مسبقاً ضمن تواريخ الدورة التالية — اختر تجديداً يدوياً بتواريخ أخرى",
    };
  }

  const cyclePrice =
    Number(booking.product?.pricePerDay ?? 0) * cycleDays * (booking.quantity || 1);

  let renewal;
  try {
    renewal = await db.booking.create({
      data: {
        userId: booking.userId,
        productId: booking.product.id,
        productName: booking.product.nameAr ?? booking.product.name ?? null,
        productImage: booking.product.primaryImage,
        startDate: nextStart,
        endDate: nextEnd,
        totalPrice: cyclePrice,
        status: "pending",
        escrowStatus: "none",
        hasInsurance: false,
        quantity: booking.quantity || 1,
        size: booking.size,
        color: booking.color,
        feePayer: booking.feePayer,
        recurrence: booking.recurrence,
        renewalsLeft: Math.max(0, booking.renewalsLeft - 1),
        parentBookingId: booking.id,
        cyclePrice,
        autoRenew: booking.autoRenew,
      },
    });
  } catch (e) {
    // الدفاع الثاني: قيد التفرد على parentBookingId — P2002 يعني أن
    // سباقاً متزامناً أنشأ الدورة للتو (حتى خارج القفل نفسه).
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return {
        ok: false,
        status: 409,
        code: "RENEWAL_EXISTS",
        error: "دورة التجديد التالية موجودة أصلاً لهذا الحجز",
      };
    }
    throw e;
  }

  // مسودة عقد للدورة الجديدة (نفس مولّد الشروط)
  await ensureContract(renewal.id).catch((e) => logger.error("ensureContract failed for " + renewal.id, errorMessage(e)));

  await db.notification
    .create({
      data: {
        userId: booking.userId!,
        type: "booking",
        title: "دورة كراء متكرر جديدة",
        message: `دورة جديدة (${booking.recurrence === "weekly" ? "أسبوعية" : "شهرية"}) لحجز «${renewal.productName ?? "منتج"}» من ${nextStart} إلى ${nextEnd} بقيمة ${formatDZD(cyclePrice)} — تتوفر دورات متبقية: ${renewal.renewalsLeft}.${
          booking.autoRenew ? " التجديد التلقائي مفعّل من محفظتك." : " أكمل السداد لتأكيدها."
        }`,
      },
    })
    .catch(() => null);

  // السداد الفوري: المستأجر صاحب الحجز حصراً (المحفظة محفظته)
  let payment: ChargeOutcome | null = null;
  let needsPayment = true;
  if (opts.chargeNow && booking.userId === userId) {
    payment = await chargeBookingFromWallet(userId, renewal.id);
    if (payment.ok) needsPayment = false;
  } else if (booking.userId === userId && booking.autoRenew) {
    // تجديد تلقائي (كنسة): يسدد إن توفر الرصيد — وإلا تبقى الدورة pending
    payment = await chargeBookingFromWallet(booking.userId!, renewal.id);
    if (payment.ok) needsPayment = false;
  }

  return {
    ok: true,
    renewal: {
      id: renewal.id,
      startDate: renewal.startDate ?? nextStart,
      endDate: renewal.endDate ?? nextEnd,
      cyclePrice,
      status: payment?.ok ? payment.booking.status : renewal.status,
      escrowStatus: payment?.ok ? payment.booking.escrowStatus : renewal.escrowStatus,
      renewalsLeft: renewal.renewalsLeft,
    },
    payment,
    needsPayment,
  };
}

// ── 2) انتقال الحالة (آلة الحالات الحرفية من القديم) ──
/** ناتج انتقال الحالة — الطبقة HTTP (المسار) هي من يغلّفه. */
export type TransitionOutcome =
  | {
      ok: true;
      booking: { id: string; status: string; escrowStatus: string };
      previousStatus: string;
      newStatus: string;
    }
  | { ok: false; status: number; error: string };

export async function transitionBookingStatusCore(
  userId: string,
  bookingId: string,
  newStatus: string
): Promise<TransitionOutcome> {
  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  if (!booking) return { ok: false, status: 404, error: "الحجز غير موجود" };

  const authz = await resolveBookingAccess(userId, booking);
  if (!authz.allowed) return { ok: false, status: 403, error: "غير مصرّح بتعديل حالة هذا الحجز" };

  if (newStatus === "cancelled") {
    return { ok: false, status: 400, error: "لإلغاء الحجز، استخدم مسار الإلغاء المخصّص (مع سياسة الاسترداد)" };
  }

  if (!canTransition(booking.status, newStatus)) {
    return {
      ok: false,
      status: 400,
      error: `لا يمكن الانتقال من "${BOOKING_STATUS_LABELS_AR[booking.status] ?? booking.status}" إلى "${BOOKING_STATUS_LABELS_AR[newStatus] ?? newStatus}"`,
    };
  }

  // SEC-FLOW (P0-5): لا انتقال للحالة «الأمامية» دون أموال محتجزة فعلًا.
  // الدرس: المستأجر كان يستطيع pending→confirmed→active→completed يدويًا
  // بلا سداد، فيرى البائع حجزًا «مؤكدًا» بلا ضمان وتنتفخ درجة الثقة.
  //   confirmed/active → تتطلبان escrow=held (سداد حقيقي محتجز)
  //   completed        → يتم حصراً عبر تحرير الضمان (escrow=released)؛
  //                      مسار release-escrow هو من يضع completed بنفسه.
  if (
    (newStatus === "confirmed" || newStatus === "active") &&
    booking.escrowStatus !== "held"
  ) {
    return {
      ok: false,
      status: 402,
      error: "لا يمكن تأكيد الحجز أو تفعيله قبل السداد والاحتجاز في الضمان — استخدم مسار السداد",
    };
  }
  if (newStatus === "completed" && booking.escrowStatus !== "released") {
    return {
      ok: false,
      status: 400,
      error: "إتمام الحجز يتم عبر تحرير الضمان (مسار وصل الاستلام) — لا يمكن إتمامه يدويًا",
    };
  }

  // SEC-RACE (P0-2): CAS ذرّي — الشرط يعيد التحقق من (الحالة + الضمان)
  // لحظة التنفيذ داخل قاعدة البيانات؛ المتسابق الثاني يكتشف count=0.
  const claimed = await db.booking.updateMany({
    where: {
      id: booking.id,
      status: booking.status,
      escrowStatus: booking.escrowStatus,
    },
    data: { status: newStatus },
  });
  if (claimed.count === 0) {
    return { ok: false, status: 409, error: "حالة الحجز تغيّرت للتو — أعد المحاولة" };
  }

  if (booking.userId) {
    await db.notification
      .create({
        data: {
          userId: booking.userId,
          type: "booking",
          title: "تحديث حالة الحجز",
          message: `تم تحديث حالة حجز "${booking.productName ?? "منتج"}" إلى "${BOOKING_STATUS_LABELS_AR[newStatus] ?? newStatus}"`,
        },
      })
      .catch(bestEffort("side-effect", "best-effort state update failed"));
  }

  return {
    ok: true,
    booking: {
      id: booking.id,
      status: newStatus,
      escrowStatus: booking.escrowStatus,
    },
    previousStatus: booking.status,
    newStatus,
  };
}

// ── 3) الإلغاء + سياسة الاسترداد (حرفي + إصلاح محسّن) ──
/** ناتج الإلغاء — سبب الإلغاء (cancelReason) تستخرجه طبقة HTTP من الجسم. */
export type CancelOutcome =
  | {
      ok: true;
      booking: { id: string; status: string; escrowStatus: string };
      refundAmount: number;
      refundPercent: number;
      depositReturned: number;
      escrowWasHeld: boolean;
    }
  | { ok: false; status: number; error: string };

export async function cancelBookingCore(
  userId: string,
  bookingId: string,
  cancelReason: string
): Promise<CancelOutcome> {
  // فشل القاعدة العابر يمرّ إلى حارس 500 في المسار (مواءمة الإخوة) —
  // 404 يبقى للحجز المفقود فعلاً فقط.
  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  if (!booking) return { ok: false, status: 404, error: "الحجز غير موجود" };

  const authz = await resolveBookingAccess(userId, booking);
  if (!authz.allowed) return { ok: false, status: 403, error: "غير مصرّح بإلغاء هذا الحجز" };

  if (!canCancel(booking.status)) {
    return {
      ok: false,
      status: 400,
      error: `لا يمكن إلغاء حجز بحالة "${BOOKING_STATUS_LABELS_AR[booking.status] ?? booking.status}"`,
    };
  }

  const payment = booking.userId
    ? await db.payment.findFirst({
        // SEC-RACE: الدفعة المحتجزة تحديداً — أحدث دفعة قد تكون رسوم خدمة
        // بلا escrow، وحساب الوديعة على غيرها يفسد مسك الدفاتر.
        where: { bookingId, escrowStatus: "held" },
        orderBy: { createdAt: "desc" },
      })
    : null;

  const escrowWasHeld = booking.escrowStatus === "held";
  const policy = computeRefundPolicy(booking.startDate, Number(booking.totalPrice));

  // في سكة المحفظة: الكراء يُسترد بنسبة السياسة + الوديعة كاملة تُعاد
  // (الوديعة ضمان وليست أجراً — إصلاح القصّ القديم في مسك الدفاتر).
  const rentRefund = escrowWasHeld ? policy.refundAmount : 0;
  const depositHeld = escrowWasHeld && payment ? Math.max(0, Number(payment.amount) - Number(booking.totalPrice)) : 0;
  const refundAmount = rentRefund + depositHeld;

  const productName = booking.productName ?? "حجز";

  let result: { refundAmount: number; depositHeld: number };
  try {
    result = await db.$transaction(async (tx) => {
      // SEC-RACE (P0-2): استحواذ ذرّي — عند وجود ضمان محتجز يتطلب الاستحواذ
      // escrow=held أيضاً: إن سبقنا تحرير الضمان (release) أو الاسترداد الإداري
      // في سباق متزامن فسيتخطى الإلغاء بلا استرداد مزدوج.
      const claimed = await tx.booking.updateMany({
        where: {
          id: bookingId,
          status: { in: ["pending", "confirmed", "active"] },
          ...(escrowWasHeld ? { escrowStatus: "held" } : {}),
        },
        data: {
          status: "cancelled",
          ...(escrowWasHeld ? { escrowStatus: "refunded" } : {}),
        },
      });
      if (claimed.count === 0) {
        throw new Error(ESCROW_ALREADY_SETTLED);
      }

      await tx.contract.updateMany({
        where: { bookingId, status: { in: ["draft", "signed"] } },
        data: { status: "expired" },
      });

      if (escrowWasHeld && payment) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { escrowStatus: "refunded", status: "refunded" },
        });
        await tx.transaction.create({
          data: {
            userId: booking.userId!,
            type: "ESCROW_REFUNDED",
            amount: payment.amount,
            referenceId: booking.id,
            note: `استرداد ضمان حجز "${productName}" — إلغاء (القانون 18-05 مادة 22)`,
          },
        });
        // سجل الاسترداد — تم فعلياً عبر المحفظة (wallet_credit فوري مكتمل)
        await tx.refundRecord.create({
          data: {
            bookingId: booking.id,
            paymentId: payment.id,
            userId: booking.userId!,
            amount: refundAmount,
            reason: "cancelled",
            status: "completed",
            transferMethod: "wallet_credit",
            completedAt: new Date(),
            refundDeadline: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
            processedBy: userId,
            notes: `إلغاء — سياسة ${policy.refundPercent}% على الكراء + وديعة كاملة${cancelReason ? ` | السبب: ${cancelReason}` : ""}`,
          },
        });
      }

      if (refundAmount > 0 && booking.userId) {
        // B1: الائتمان + قيد INCOME عبر سدّ المال الموحّد (النوتة حرفية)
        await postMoneyEvent(tx, {
          userId: booking.userId,
          direction: "credit",
          amount: refundAmount,
          transactionType: "INCOME",
          referenceId: booking.id,
          note: `استرداد إلغاء حجز "${productName}" — كراء ${policy.refundPercent}% + الوديعة`,
        });
      }

      return { refundAmount, depositHeld };
    }, TX_BUDGET);

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    if (booking.userId) {
      await db.notification
        .create({
          data: {
            userId: booking.userId,
            type: "financial",
            title: "تم إلغاء الحجز",
            message: escrowWasHeld
              ? `تم إلغاء حجز "${productName}" واسترداد ${formatDZD(refundAmount)} إلى محفظتك (كراء ${policy.refundPercent}% + وديعة).${cancelReason ? ` السبب: ${cancelReason}` : ""}`
              : `تم إلغاء حجز "${productName}". لا يوجد مبلغ لاسترداده لأن السداد لم يتم.${cancelReason ? ` السبب: ${cancelReason}` : ""}`,
          },
        })
        .catch((e) => logger.error("notification failed for booking " + booking.id, errorMessage(e)));
    }
  } catch (e) {
    if (e instanceof Error && isEscrowAlreadySettled(e)) {
      return { ok: false, status: 409, error: "الحجز سُوِّيَ للتو (إلغاء/تحرير) — لا إلغاء مزدوج" };
    }
    throw e;
  }

  return {
    ok: true,
    booking: { id: booking.id, status: "cancelled", escrowStatus: escrowWasHeld ? "refunded" : booking.escrowStatus },
    refundAmount: result.refundAmount,
    refundPercent: policy.refundPercent,
    depositReturned: result.depositHeld,
    escrowWasHeld,
  };
}

// ── 4) تحرير الضمان (مادة 17) + العمولة + دفعة البائع + إتمام العقد ──
/** ناتج تحرير الضمان — الطبقة HTTP (المسار) هي من يغلّفه. */
export type ReleaseOutcome =
  | {
      ok: true;
      booking: { id: string; status: string; escrowStatus: string };
      platformFee: number;
      vendorNetAmount: number;
      commissionRate: number;
      depositReturned: number;
      lateFee: number;
      payoutRecordId: string | null;
      /** E1: معرّفات دفعات الباقة (بائع لكل صف) — فارغة للحجوزات الفردية. */
      payoutRecordIds: string[];
      contractFinalized: boolean;
    }
  | { ok: false; status: number; error: string };

export async function releaseEscrowCore(
  userId: string,
  bookingId: string
): Promise<ReleaseOutcome> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: { product: { select: { vendorId: true, nameAr: true, pricePerDay: true } } },
  });
  if (!booking) return { ok: false, status: 404, error: "الحجز غير موجود" };

  const authz = await resolveBookingAccess(userId, booking);
  if (!authz.allowed) return { ok: false, status: 403, error: "غير مصرّح بتحرير الضمان لهذا الحجز" };

  if (!canRelease(booking.status, booking.escrowStatus)) {
    return {
      ok: false,
      status: 400,
      error: `حالة الحجز "${BOOKING_STATUS_LABELS_AR[booking.status] ?? booking.status}" أو الضمان "${booking.escrowStatus}" غير صالحة للتحرير — يتطلب ضماناً محتجزاً وحجزاً مؤكداً أو نشطاً أو متأخراً`,
    };
  }
  if (!booking.userId) return { ok: false, status: 400, error: "الحجز لا يملك مستخدماً" };

  // البند 7 من العقد (contract-terms): «في حالة نزاع يُحتجز المبلغ حتى
  // يتم الفصل» — نزاع نشط على الحجز يمنع التحرير بكود مستقر 409
  // DISPUTE_OPEN تلتقطه الواجهة (المصدر: state-machines).
  const activeDispute = await db.dispute.findFirst({
    where: { bookingId, status: { in: [...ACTIVE_DISPUTE_STATUSES] } },
    select: { id: true },
  });
  if (activeDispute) {
    return { ok: false, status: 409, error: "DISPUTE_OPEN" };
  }

  const payment = await db.payment.findFirst({
    // SEC-RACE: الدفعة المحتجزة تحديداً — حساب الوديعة (المُدفَع − الكراء)
    // لا يصحّ على أي دفعة أخرى (رسوم خدمة مثلاً).
    where: { bookingId, escrowStatus: "held" },
    orderBy: { createdAt: "desc" },
  });
  if (!payment) return { ok: false, status: 404, error: "لم يتم العثور على دفعة لهذا الحجز" };

  const contract = await db.contract.findFirst({ where: { bookingId } });

  const vendorId = booking.product?.vendorId ?? null;
  const vendorProfile = vendorId
    ? await db.vendor.findUnique({
        where: { id: vendorId },
        select: { commissionRate: true, nameAr: true, userId: true },
      })
    : null;

  // العمولة: نسبة البائع (Vendor.commissionRate) وإلا 10% — حرفي من القديم
  // توزيعها يتبع خيار «من يدفع رسوم الخدمة» (درس RentSpree):
  //   vendor (الافتراضي التاريخي): المؤجر يتحمّلها كاملة عند التحرير
  //   renter: المستأجر حصّلها كاملة وقت السداد (إيراد مسجّل) → المؤجر يستلم صافي الكراء كاملاً
  //   split: مناصفة — نصف مسجّل وقت السداد، والنصف الآخر يُقتطع هنا
  const commissionRate = effectiveCommissionRate(vendorProfile?.commissionRate);
  const fullCommission = computeServiceFee(Number(booking.totalPrice), commissionRate);
  const bookingFeePayer = normalizeFeePayer(booking.feePayer);
  // حصة المؤجر فقط هي ما يُقتطع الآن (الباقي حُصّل مسبقاً وقت السداد)
  const platformFeeRounded = vendorCommissionDue(bookingFeePayer, fullCommission);
  const vendorNetAmount = Number(booking.totalPrice) - platformFeeRounded;

  // الوديعة المحتجزة = المدفوع − الكراء
  const depositHeld = Math.max(0, Number(payment.amount) - Number(booking.totalPrice));

  // غرامة تأخير الإرجاع — العقد المعلن في escrow.ts موصول هنا أخيراً
  // (سابقاً: بريد late-check يَعِد بالخصم ولا مسار يخصم). تُحتسب فقط
  // للحوارات المتأخرة عن endDate، ومسقوفة بالوديعة المحتجزة.
  const daysLate = daysLateFrom(booking.endDate, new Date());
  const lateFeePerDay = computeLateFeePerDay(Number(booking.product?.pricePerDay ?? 0));
  const lateFee = computeAccruedLateFee(daysLate, lateFeePerDay, depositHeld);
  const depositRefund = computeDepositReturn(depositHeld, lateFee);

  // ── E1 (Phase E): وجهة مال الباقة ──
  // حجز الباقة (bundleId موجود، productId=null) يوزّع صافي المال على
  // بائعي منتجاتها بنسبة السعر اليومي: PayoutRecord لكل (حجز، بائع)،
  // وحصة المنتجات بلا بائع تُسجّل إيراداً للمنصة (bundle_vendorless).
  // الحساب خارج المعاملة (قراءات صافية — نمط vendorProfile)، والكتابة
  // داخلها؛ فشل التوزيع يفشل التحرير كله (لا مال بلا دفتر).
  let bundleSplit: BundleSplitResult | null = null;
  if (booking.bundleId) {
    const bundleItems = await db.bundleItem.findMany({
      where: { bundleId: booking.bundleId },
      orderBy: { order: "asc" },
      select: {
        product: { select: { vendorId: true, pricePerDay: true } },
      },
    });
    try {
      bundleSplit = splitBundleNet(
        vendorNetAmount,
        bundleItems.map((it) => ({
          vendorId: it.product?.vendorId ?? null,
          pricePerDay: Number(it.product?.pricePerDay ?? 0), // Number(): درع Phase L
        }))
      );
    } catch (e) {
      logger.error("booking-core/releaseEscrowCore", "bundle split failed for " + booking.id, { error: errorMessage(e) });
      return { ok: false, status: 500, error: "تعذّر حساب توزيع مال الباقة — التحرير مُلغى" };
    }
  }

  let result: {
    updatedBooking: Awaited<ReturnType<typeof db.booking.findUniqueOrThrow>>;
    payoutRecordIds: string[];
  };
  try {
    result = await db.$transaction(async (tx) => {
      // SEC-RACE (P0-2): استحواذ ذرّي — نمط webhook/settle.ts نفسه.
      // A2: overdue مؤهلة الآن للتحرير (state-machines) — أول طلب يربح
      // الشرط (held + مؤهل) وينفّذ كل الآثار المالية (غرامة التأخير
      // المتراكمة + وديعة المستأجر + دفعة البائع + العمولة)، والطلبات
      // المتزامنة تكتشف count=0 وتنسحب — لا وديعة مضاعفة ولا payout مكرر.
      const claimed = await tx.booking.updateMany({
        where: {
          id: bookingId,
          escrowStatus: "held",
          status: { in: [...RELEASE_ELIGIBLE_STATUSES] },
        },
        data: { escrowStatus: "released", status: "completed" },
      });
      if (claimed.count === 0) {
        throw new Error(ESCROW_ALREADY_SETTLED);
      }
      const updatedBooking = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
      });

      await tx.payment.update({
        where: { id: payment.id },
        data: { escrowStatus: "released", status: "released" },
      });

      await tx.transaction.create({
        data: {
          userId: booking.userId!,
          type: "ESCROW_RELEASED",
          amount: booking.totalPrice,
          referenceId: booking.id,
          note: "تحرير الضمان — وصل استلام مسجل (مادة 17 من القانون 18-05)",
        },
      });

      if (contract) {
        const hash =
          contract.contractHash ??
          (contract.terms
            ? computeContractHash(contract.terms, booking.id)
            : null);
        await tx.contract.update({
          where: { id: contract.id },
          data: { status: "finalized", isFinalized: true, contractHash: hash },
        });
      }

      // استرداد صافي الوديعة (مخصوماً منها غرامة التأخير إن وجدت)
      // B1: الائتمان + قيد INCOME عبر سدّ المال الموحّد
      if (depositRefund > 0) {
        await postMoneyEvent(tx, {
          userId: booking.userId!,
          direction: "credit",
          amount: depositRefund,
          transactionType: "INCOME",
          referenceId: booking.id,
          note:
            lateFee > 0
              ? `استرداد وديعة العناية (${formatDZD(depositRefund)}) — اقتُطعت غرامة تأخير ${formatDZD(lateFee)} (${daysLate} يوماً)`
              : "استرداد وديعة العناية إلى المحفظة — سلامة الإرجاع مُثبتة",
        });
      }

      // قيد غرامة التأخير + إيراد المنصة — فقط إن تراكمت فعلاً
      if (lateFee > 0) {
        await tx.transaction.create({
          data: {
            userId: booking.userId!,
            type: "EXPENDITURE",
            amount: lateFee,
            referenceId: booking.id,
            note: `غرامة تأخير الإرجاع (${daysLate} يوماً × ${formatDZD(lateFeePerDay)}) — مسقوفة بالوديعة المحتجزة`,
          },
        });
        await tx.platformRevenue.create({
          data: {
            source: "late_fee",
            amount: lateFee,
            bookingId: booking.id,
            rate: LATE_FEE_DAILY_RATE,
            note: `غرامة تأخير حجز #${booking.id} — ${daysLate} يوماً بمعدل ${formatDZD(lateFeePerDay)}/يوم`,
          },
        });
      }


      // دفعة البائع الصافية (نموذج ياسير: تسديد يدوي لاحقاً)
      // E1: حجز الباقة → صف لكل بائع حصة (المجموع = الصافي حرفياً)،
      // وحصة المنقولات بلا بائع → إيراد منصة bundle_vendorless.
      const payoutRecordIds: string[] = [];
      if (bundleSplit) {
        for (const share of bundleSplit.vendorShares) {
          const created = await tx.payoutRecord.create({
            data: {
              bookingId: booking.id,
              vendorId: share.vendorId,
              userId: booking.userId!,
              amount: share.amount,
              status: "pending_payout",
              notes: `تحرير ضمان حجز باقة #${booking.id} — حصة بائع من الصافي (${booking.totalPrice} دج إجمالاً − عمولة ${platformFeeRounded} دج) = ${share.amount} دج`,
            },
            select: { id: true },
          });
          payoutRecordIds.push(created.id);
        }
        if (bundleSplit.vendorlessAmount > 0) {
          await tx.platformRevenue.create({
            data: {
              source: "bundle_vendorless",
              amount: bundleSplit.vendorlessAmount,
              bookingId: booking.id,
              note: `حصة منتجات بلا بائع في باقة حجز #${booking.id}`,
            },
          });
        }
      } else if (vendorId) {
        const created = await tx.payoutRecord.create({
          data: {
            bookingId: booking.id,
            vendorId,
            userId: booking.userId!,
            amount: vendorNetAmount,
            status: "pending_payout",
            notes: `تحرير ضمان حجز #${booking.id} — مادة 17 | إجمالي: ${booking.totalPrice} دج — عمولة المنصة (${commissionRate}%): ${platformFeeRounded} دج — صافي المؤجر: ${vendorNetAmount} دج`,
          },
          select: { id: true },
        });
        payoutRecordIds.push(created.id);
      }

      if (platformFeeRounded > 0) {
        await tx.platformRevenue.create({
          data: {
            source: "commission",
            amount: platformFeeRounded,
            bookingId: booking.id,
            rate: commissionRate,
          note: `عمولة حجز #${booking.id} (${commissionRate}%) — إجمالي ${booking.totalPrice} دج | خيار «من يدفع»: ${
            bookingFeePayer === "vendor"
              ? "المؤجر يتحمّلها"
              : bookingFeePayer === "split"
                ? "مناصفة (نصف المستأجر حُصّل وقت السداد)"
                : "المستأجر (حُصّلت وقت السداد)"
          }`,
          },
        });
      }

      return { updatedBooking, payoutRecordIds };
    }, TX_BUDGET);

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    await db.notification
      .create({
        data: {
          userId: booking.userId!,
          type: "financial",
          title: "تحرير الضمان",
          message:
            lateFee > 0
              ? `تم تحرير الكراء للمؤجر وإعادة وديعتك (${formatDZD(depositRefund)}) إلى المحفظة — اقتُطعت غرامة تأخير ${formatDZD(lateFee)} — وصل الاستلام مسجل (مادة 17)`
              : `تم تحرير الكراء للمؤجر وإعادة وديعتك (${formatDZD(depositHeld)}) إلى المحفظة — وصل الاستلام مسجل (مادة 17)`,
        },
      })
      .catch((e) => logger.error("notification failed for booking " + booking.id, errorMessage(e)));
  } catch (e) {
    if (e instanceof Error && isEscrowAlreadySettled(e)) {
      return { ok: false, status: 409, error: "الضمان سُوِّيَ للتو (تحرير/إلغاء/استرداد) — لا تحرير مزدوج" };
    }
    throw e;
  }

  // إتمام حجز نظيف مكوّن ثقة (S7): إعادة اشتقاق درجة المستأجر
  // بعد الصيرورة إلى «مكتمل» — خارج المعاملة عمدًا حتى لا يعلّقها فشل
  const renterId = result.updatedBooking.userId;
  if (renterId) {
    await recomputeTrustScore(renterId);
  }

  return {
    ok: true,
    booking: {
      id: result.updatedBooking.id,
      status: result.updatedBooking.status,
      escrowStatus: result.updatedBooking.escrowStatus,
    },
    platformFee: platformFeeRounded,
    vendorNetAmount,
    commissionRate,
    depositReturned: depositRefund,
    lateFee,
    payoutRecordId: result.payoutRecordIds[0] ?? null,
    payoutRecordIds: result.payoutRecordIds,
    contractFinalized: !!contract,
  };
}

// ── 5) استرداد إداري كامل (admin/staff — حرفي من القديم) ──
/**
 * ناتج الاسترداد الإداري — بوابة الجلسة (401) وبوابة الدور (403)
 * تستخرجهما طبقة HTTP (VICTORY-V2: فصل دلالي بين لا-جلسة ولا-صلاحية).
 */
export type RefundOutcome =
  | {
      ok: true;
      booking: { id: string; status: string; escrowStatus: string };
      refundAmount: number;
    }
  | { ok: false; status: number; error: string };

export async function refundEscrowAdminCore(
  staffId: string,
  bookingId: string,
  reason: string
): Promise<RefundOutcome> {
  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  if (!booking) return { ok: false, status: 404, error: "الحجز غير موجود" };
  if (booking.status === "completed") {
    return { ok: false, status: 400, error: "لا يمكن استرداد ضمان حجز مكتمل" };
  }
  if (booking.escrowStatus !== "held") {
    return { ok: false, status: 400, error: "لا يوجد ضمان محتجز لهذا الحجز" };
  }

  const payment = await db.payment.findFirst({
    // SEC-RACE: الدفعة المحتجزة تحديداً — الاسترداد يطابق ما هو محتجز فعلًا
    where: { bookingId, escrowStatus: "held" },
    orderBy: { createdAt: "desc" },
  });
  if (!payment || !booking.userId) {
    return { ok: false, status: 404, error: "لا توجد دفعة مرتبطة بهذا الحجز" };
  }

  const refundAmount = payment.amount; // الكراء + الوديعة كما دُفع فعلاً

  try {
    await db.$transaction(async (tx) => {
      // SEC-RACE (P0-2): استحواذ ذرّي — إن سبقنا تحرير الضمان أو الإلغاء
      // في سباق متزامن فسيتخطى الاسترداد الإداري بلا ائتمان مزدوج.
      const claimed = await tx.booking.updateMany({
        where: { id: bookingId, escrowStatus: "held", status: { not: "completed" } },
        data: { status: "cancelled", escrowStatus: "refunded" },
      });
      if (claimed.count === 0) {
        throw new Error(ESCROW_ALREADY_SETTLED);
      }

      await tx.payment.update({
        where: { id: payment.id },
        data: { escrowStatus: "refunded", status: "refunded" },
      });
      await tx.contract.updateMany({
        where: { bookingId, status: { in: ["draft", "signed"] } },
        data: { status: "expired" },
      });
      // B1: الائتمان + قيد ESCROW_REFUNDED عبر سدّ المال الموحّد
      await postMoneyEvent(tx, {
        userId: booking.userId!,
        direction: "credit",
        amount: Number(refundAmount), // Number(): درع Phase L
        transactionType: "ESCROW_REFUNDED",
        referenceId: booking.id,
        note: `استرداد إداري كامل (${reason}) — ${formatDZD(Number(refundAmount))} إلى المحفظة`,
      });
      await tx.refundRecord.create({
        data: {
          bookingId: booking.id,
          paymentId: payment.id,
          userId: booking.userId!,
          amount: refundAmount,
          reason,
          status: "completed",
          transferMethod: "wallet_credit",
          completedAt: new Date(),
          refundDeadline: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
          processedBy: staffId,
          notes: "استرداد إداري — ائتمان محفظة فوري",
        },
      });
    }, TX_BUDGET);

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    await db.notification
      .create({
        data: {
          userId: booking.userId!,
          type: "financial",
          title: "استرداد إداري",
          message: `تم استرداد ${formatDZD(Number(refundAmount))} كاملة إلى محفظتك بقرار إداري (${reason}).`,
        },
      })
      .catch((e) => logger.error("notification failed for booking " + booking.id, errorMessage(e)));
  } catch (e) {
    if (e instanceof Error && isEscrowAlreadySettled(e)) {
      return { ok: false, status: 409, error: "الضمان سُوِّيَ للتو (تحرير/إلغاء) — لا استرداد مزدوج" };
    }
    throw e;
  }

  return {
    ok: true,
    booking: { id: booking.id, status: "cancelled", escrowStatus: "refunded" },
    refundAmount: Number(refundAmount), // Number(): درع Phase L
  };
}
