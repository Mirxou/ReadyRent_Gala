// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — محرك دورة حياة الحجز (المصدر الموحّد الوحيد)
// نقل حرفي لمنطق التطبيق القديم + تحسينات مقصودة موثّقة:
//   • السداد عبر المحفظة بديلاً عن Chargily (نفس الحالة النهائية)
//   • استرداد الوديعة إلى المحفظة عند التحرير/الإلغاء (سكك المحفظة)
//   • سلسلة الانتقال صالحـة للبائع صاحب المنتج أيضاً (إصلاح قديم)
// كل مسارات API ومسار لوحة البائع تستدعي هذه الدوال — لا ازدواجية.
// ═══════════════════════════════════════════════════════════════
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { recomputeTrustScore } from "@/lib/trust-score";
import {
  computeDepositHeld,
  computeRefundPolicy,
} from "@/lib/escrow";
import {
  generateContractTerms,
  computeContractHash,
} from "@/lib/contract-terms";

const json = (data: unknown, status = 200) =>
  Response.json(data as object, { status });

export const VALID_TRANSITIONS: Record<string, string[]> = {
  pending: ["confirmed"],
  confirmed: ["active"],
  active: ["completed"],
};

export const STATUS_LABELS_AR: Record<string, string> = {
  pending: "قيد الانتظار",
  confirmed: "مؤكد",
  active: "نشط",
  completed: "مكتمل",
  cancelled: "ملغي",
  overdue: "متأخر",
};

/** هل المستخدم صاحب الحجز / مشرف / بائع يملك منتج الحجز؟ */
export async function canManageBooking(userId: string, booking: { userId: string | null; productId: string | null }) {
  if (booking.userId === userId) return { allowed: true, as: "owner" as const };
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (user?.role === "admin" || user?.role === "staff") {
    return { allowed: true, as: "admin" as const };
  }
  if (booking.productId) {
    const product = await db.product.findUnique({
      where: { id: booking.productId },
      select: { vendorId: true },
    });
    if (product?.vendorId) {
      const vendor = await db.vendor.findUnique({
        where: { id: product.vendorId },
        select: { userId: true },
      });
      if (vendor?.userId === userId) return { allowed: true, as: "vendor" as const };
    }
  }
  return { allowed: false, as: null };
}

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
  let vendorName = "STANDARD.Rent";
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
  const depositAmount = payment ? Math.max(0, payment.amount - booking.totalPrice) : 0;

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
    totalPrice: booking.totalPrice,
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
export async function ensureContract(bookingId: string) {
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
export async function payBookingFromWallet(req: NextRequest, bookingId: string) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "سجّل الدخول لإتمام السداد" }, 401);

  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: { product: { select: { id: true, nameAr: true, depositAmount: true, pricePerDay: true } } },
  });
  if (!booking) return json({ error: "الحجز غير موجود" }, 404);
  if (booking.userId !== user.id) return json({ error: "غير مصرّح بالسداد عن هذا الحجز" }, 403);

  if (booking.status !== "pending" || booking.escrowStatus !== "none") {
    return json(
      { error: `حالة الحجز "${STATUS_LABELS_AR[booking.status] ?? booking.status}" لا تسمح بالسداد` },
      400
    );
  }

  const rent = booking.totalPrice;
  const deposit = computeDepositHeld(booking.product?.depositAmount, rent);
  // حصة المستأجر من رسوم الخدمة (خيار RentSpree «من يدفع») — رسم
  // خدمة غير محتجز: يُحصّل خارج الضمان ويُقيَّد إيراد منصة فوراً.
  // يُعاد حسابها خادميّاً من نفس نسبة التحرير (اتساق لا ثقة للعميل).
  const feePayer = (booking.feePayer === "renter" || booking.feePayer === "split")
    ? booking.feePayer
    : "vendor";
  const vendorProfileForFee = booking.productId
    ? await db.vendor.findFirst({
        where: { products: { some: { id: booking.productId } } },
        select: { commissionRate: true },
      })
    : null;
  const commissionRate = vendorProfileForFee?.commissionRate ?? 10;
  const serviceFee = Math.round((rent * commissionRate) / 100);
  const renterFeeShare =
    feePayer === "renter" ? serviceFee : feePayer === "split" ? Math.round(serviceFee / 2) : 0;

  const charge = rent + deposit;
  const totalDue = charge + renterFeeShare;

  try {
    const result = await db.$transaction(async (tx) => {
      const fresh = await tx.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true },
      });
      if (!fresh || fresh.walletBalance < totalDue) {
        throw new Error("INSUFFICIENT_FUNDS");
      }

      await tx.user.update({
        where: { id: user.id },
        data: { walletBalance: { decrement: totalDue } },
      });

      const payment = await tx.payment.create({
        data: {
          userId: user.id,
          bookingId: booking.id,
          amount: charge,
          method: "wallet",
          status: "completed",
          escrowStatus: "held",
          requires3DSecure: false,
        },
      });

      const updated = await tx.booking.update({
        where: { id: booking.id },
        data: { status: "confirmed", escrowStatus: "held" },
      });

      await tx.transaction.createMany({
        data: [
          {
            userId: user.id,
            type: "EXPENDITURE",
            amount: charge,
            referenceId: booking.id,
            note: `سداد حجز «${booking.productName ?? "منتج"}» — كراء ${rent} دج + وديعة ${deposit} دج`,
          },
          {
            userId: user.id,
            type: "ESCROW_HELD",
            amount: charge,
            referenceId: booking.id,
            note: `احتجاز ${charge} دج في الضمان لحجز «${booking.productName ?? "منتج"}»`,
          },
        ],
      });

      // حصة المستأجر من رسوم الخدمة — إيراد منصة فوري (خارج الضمان)
      if (renterFeeShare > 0) {
        await tx.transaction.create({
          data: {
            userId: user.id,
            type: "EXPENDITURE",
            amount: renterFeeShare,
            referenceId: booking.id,
            note: `رسوم خدمة الحماية (حصة المستأجر — خيار «من يدفع الرسوم»: ${
              feePayer === "renter" ? "يتحمّلها المستأجر" : "مناصفة"
            })`,
          },
        });
        await tx.platformRevenue.create({
          data: {
            source: "commission_renter_share",
            amount: renterFeeShare,
            bookingId: booking.id,
            rate: commissionRate,
            note: `حصة المستأجر من عمولة الخدمة — feePayer=${feePayer}`,
          },
        });
      }

      await tx.notification.create({
        data: {
          userId: user.id,
          type: "financial",
          title: "تم تأكيد الحجز",
          message: `تم سداد ${totalDue.toLocaleString("ar-DZ")} دج (كراء + وديعة${
            renterFeeShare > 0 ? ` + رسوم خدمة ${renterFeeShare.toLocaleString("ar-DZ")} دج` : ""
          }) واحتجاز ${charge.toLocaleString("ar-DZ")} دج في الضمان — مسودة عقدك جاهزة للتوقيع.`,
        },
      });

      return { payment, updated };
    });

    // توليد العقد خارج المعاملة (عملية قراءة صافية — آمنة)
    const contract = await ensureContract(booking.id).catch(() => null);

    return json({
      booking: {
        id: booking.id,
        status: result.updated.status,
        escrowStatus: result.updated.escrowStatus,
      },
      charge,
      rent,
      deposit,
      renterFeeShare,
      serviceFee,
      feePayer,
      walletBalance: user.walletBalance - totalDue,
      contractId: contract?.id ?? null,
    });
  } catch (e) {
    if (e instanceof Error && e.message === "INSUFFICIENT_FUNDS") {
      return json(
        {
          error: `رصيد المحفظة غير كافٍ — المطلوب ${totalDue.toLocaleString("ar-DZ")} دج (كراء + وديعة${
            renterFeeShare > 0 ? " + رسوم خدمة" : ""
          })`,
          code: "INSUFFICIENT_FUNDS",
          charge: totalDue,
        },
        402
      );
    }
    console.error("payBookingFromWallet error:", e);
    return json({ error: "تعذّر إتمام السداد — حاول لاحقاً" }, 500);
  }
}

// ── 2) انتقال الحالة (آلة الحالات الحرفية من القديم) ──
export async function transitionBookingStatus(
  req: NextRequest,
  bookingId: string,
  newStatus: string
) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "غير مصرّح" }, 401);

  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  if (!booking) return json({ error: "الحجز غير موجود" }, 404);

  const authz = await canManageBooking(user.id, booking);
  if (!authz.allowed) return json({ error: "غير مصرّح بتعديل حالة هذا الحجز" }, 403);

  if (newStatus === "cancelled") {
    return json(
      { error: "لإلغاء الحجز، استخدم مسار الإلغاء المخصّص (مع سياسة الاسترداد)" },
      400
    );
  }

  const allowedTargets = VALID_TRANSITIONS[booking.status];
  if (!allowedTargets || !allowedTargets.includes(newStatus)) {
    return json(
      {
        error: `لا يمكن الانتقال من "${STATUS_LABELS_AR[booking.status] ?? booking.status}" إلى "${STATUS_LABELS_AR[newStatus] ?? newStatus}"`,
      },
      400
    );
  }

  const updated = await db.booking.update({
    where: { id: booking.id },
    data: { status: newStatus },
  });

  if (booking.userId) {
    await db.notification
      .create({
        data: {
          userId: booking.userId,
          type: "booking",
          title: "تحديث حالة الحجز",
          message: `تم تحديث حالة حجز "${booking.productName ?? "منتج"}" إلى "${STATUS_LABELS_AR[newStatus] ?? newStatus}"`,
        },
      })
      .catch(() => {});
  }

  return json({
    booking: {
      id: updated.id,
      status: updated.status,
      escrowStatus: updated.escrowStatus,
    },
    previousStatus: booking.status,
    newStatus,
  });
}

// ── 3) الإلغاء + سياسة الاسترداد (حرفي + إصلاح محسّن) ──
export async function cancelBooking(req: NextRequest, bookingId: string) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "غير مصرّح" }, 401);

  const booking = await db.booking
    .findUnique({ where: { id: bookingId } })
    .catch(() => null);
  if (!booking) return json({ error: "الحجز غير موجود" }, 404);

  const authz = await canManageBooking(user.id, booking);
  if (!authz.allowed) return json({ error: "غير مصرّح بإلغاء هذا الحجز" }, 403);

  if (!["pending", "confirmed", "active"].includes(booking.status)) {
    return json(
      { error: `لا يمكن إلغاء حجز بحالة "${STATUS_LABELS_AR[booking.status] ?? booking.status}"` },
      400
    );
  }

  const body = await req.json().catch(() => ({}));
  const cancelReason =
    typeof (body as Record<string, unknown>)?.reason === "string"
      ? ((body as Record<string, string>).reason ?? "").slice(0, 300)
      : "";

  const payment = booking.userId
    ? await db.payment.findFirst({
        where: { bookingId },
        orderBy: { createdAt: "desc" },
      })
    : null;

  const escrowWasHeld = booking.escrowStatus === "held";
  const policy = computeRefundPolicy(booking.startDate, booking.totalPrice);

  // في سكة المحفظة: الكراء يُسترد بنسبة السياسة + الوديعة كاملة تُعاد
  // (الوديعة ضمان وليست أجراً — إصلاح القصّ القديم في مسك الدفاتر).
  const rentRefund = escrowWasHeld ? policy.refundAmount : 0;
  const depositHeld = escrowWasHeld && payment ? Math.max(0, payment.amount - booking.totalPrice) : 0;
  const refundAmount = rentRefund + depositHeld;

  const productName = booking.productName ?? "حجز";

  const result = await db.$transaction(async (tx) => {
    await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: "cancelled",
        ...(escrowWasHeld ? { escrowStatus: "refunded" } : {}),
      },
    });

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
          processedBy: user.id,
          notes: `إلغاء — سياسة ${policy.refundPercent}% على الكراء + وديعة كاملة${cancelReason ? ` | السبب: ${cancelReason}` : ""}`,
        },
      });
    }

    if (refundAmount > 0 && booking.userId) {
      await tx.user.update({
        where: { id: booking.userId },
        data: { walletBalance: { increment: refundAmount } },
      });
      await tx.transaction.create({
        data: {
          userId: booking.userId,
          type: "INCOME",
          amount: refundAmount,
          referenceId: booking.id,
          note: `استرداد إلغاء حجز "${productName}" — كراء ${policy.refundPercent}% + الوديعة`,
        },
      });
    }

    if (booking.userId) {
      await tx.notification.create({
        data: {
          userId: booking.userId,
          type: "financial",
          title: "تم إلغاء الحجز",
          message: escrowWasHeld
            ? `تم إلغاء حجز "${productName}" واسترداد ${refundAmount.toLocaleString("ar-DZ")} دج إلى محفظتك (كراء ${policy.refundPercent}% + وديعة).${cancelReason ? ` السبب: ${cancelReason}` : ""}`
            : `تم إلغاء حجز "${productName}". لا يوجد مبلغ لاسترداده لأن السداد لم يتم.${cancelReason ? ` السبب: ${cancelReason}` : ""}`,
        },
      });
    }

    return { refundAmount, depositHeld };
  });

  return json({
    booking: { id: booking.id, status: "cancelled", escrowStatus: escrowWasHeld ? "refunded" : booking.escrowStatus },
    refundAmount: result.refundAmount,
    refundPercent: policy.refundPercent,
    depositReturned: result.depositHeld,
    escrowWasHeld,
  });
}

// ── 4) تحرير الضمان (مادة 17) + العمولة + دفعة البائع + إتمام العقد ──
export async function releaseEscrow(req: NextRequest, bookingId: string) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "غير مصرّح" }, 401);

  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: { product: { select: { vendorId: true, nameAr: true } } },
  });
  if (!booking) return json({ error: "الحجز غير موجود" }, 404);

  const authz = await canManageBooking(user.id, booking);
  if (!authz.allowed) return json({ error: "غير مصرّح بتحرير الضمان لهذا الحجز" }, 403);

  if (booking.escrowStatus !== "held") {
    return json(
      { error: `حالة الضمان "${booking.escrowStatus}" غير صالحة — يجب أن تكون محتجزة` },
      400
    );
  }
  if (booking.status !== "confirmed" && booking.status !== "active") {
    return json(
      { error: `حالة الحجز "${STATUS_LABELS_AR[booking.status] ?? booking.status}" غير صالحة — يجب أن تكون مؤكدة أو نشطة` },
      400
    );
  }
  if (!booking.userId) return json({ error: "الحجز لا يملك مستخدماً" }, 400);

  const payment = await db.payment.findFirst({
    where: { bookingId },
    orderBy: { createdAt: "desc" },
  });
  if (!payment) return json({ error: "لم يتم العثور على دفعة لهذا الحجز" }, 404);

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
  const commissionRate = vendorProfile?.commissionRate ?? 10;
  const fullCommission = Math.round((booking.totalPrice * commissionRate) / 100);
  const bookingFeePayer =
    booking.feePayer === "renter" || booking.feePayer === "split"
      ? booking.feePayer
      : "vendor";
  // حصة المؤجر فقط هي ما يُقتطع الآن (الباقي حُصّل مسبقاً وقت السداد)
  const platformFeeRounded =
    bookingFeePayer === "renter"
      ? 0
      : bookingFeePayer === "split"
        ? fullCommission - Math.round(fullCommission / 2)
        : fullCommission;
  const vendorNetAmount = booking.totalPrice - platformFeeRounded;

  // الوديعة المحتجزة = المدفوع − الكراء — تُعاد كاملة لمحفظة المستأجر
  const depositHeld = Math.max(0, payment.amount - booking.totalPrice);

  const result = await db.$transaction(async (tx) => {
    const updatedBooking = await tx.booking.update({
      where: { id: bookingId },
      data: { escrowStatus: "released", status: "completed" },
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

    // استرداد الوديعة إلى محفظة المستأجر (إصلاح مسك الدفاتر القديم)
    if (depositHeld > 0) {
      await tx.user.update({
        where: { id: booking.userId! },
        data: { walletBalance: { increment: depositHeld } },
      });
      await tx.transaction.create({
        data: {
          userId: booking.userId!,
          type: "INCOME",
          amount: depositHeld,
          referenceId: booking.id,
          note: "استرداد وديعة العناية إلى المحفظة — سلامة الإرجاع مُثبتة",
        },
      });
    }

    await tx.notification.create({
      data: {
        userId: booking.userId!,
        type: "financial",
        title: "تحرير الضمان",
        message: `تم تحرير الكراء للمؤجر وإعادة وديعتك (${depositHeld.toLocaleString("ar-DZ")} دج) إلى المحفظة — وصل الاستلام مسجل (مادة 17)`,
      },
    });

    // دفعة البائع الصافية (نموذج ياسير: تسديد يدوي لاحقاً)
    let payoutRecord: { id: string } | null = null;
    if (vendorId) {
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
      payoutRecord = created;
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

    return { updatedBooking, payoutRecord };
  });

  // إتمام حجز نظيف مكوّن ثقة (S7): إعادة اشتقاق درجة المستأجر
  // بعد الصيرورة إلى «مكتمل» — خارج المعاملة عمدًا حتى لا يعلّقها فشل
  const renterId = result.updatedBooking.userId;
  if (renterId) {
    await recomputeTrustScore(renterId);
  }

  return json({
    booking: {
      id: result.updatedBooking.id,
      status: result.updatedBooking.status,
      escrowStatus: result.updatedBooking.escrowStatus,
    },
    platformFee: platformFeeRounded,
    vendorNetAmount,
    commissionRate,
    depositReturned: depositHeld,
    payoutRecordId: result.payoutRecord?.id ?? null,
    contractFinalized: !!contract,
  });
}

// ── 5) استرداد إداري كامل (admin/staff — حرفي من القديم) ──
export async function refundEscrowAdmin(req: NextRequest, bookingId: string) {
  const user = await getSessionUser(req);
  if (!user || (user.role !== "admin" && user.role !== "staff")) {
    return json({ error: "هذا الإجراء للمشرفين فقط" }, 403);
  }

  const booking = await db.booking.findUnique({ where: { id: bookingId } });
  if (!booking) return json({ error: "الحجز غير موجود" }, 404);
  if (booking.status === "completed") {
    return json({ error: "لا يمكن استرداد ضمان حجز مكتمل" }, 400);
  }
  if (booking.escrowStatus !== "held") {
    return json({ error: "لا يوجد ضمان محتجز لهذا الحجز" }, 400);
  }

  const body = await req.json().catch(() => ({}));
  const reason = String((body as Record<string, unknown>)?.reason ?? "customer_request").slice(0, 40);

  const payment = await db.payment.findFirst({
    where: { bookingId },
    orderBy: { createdAt: "desc" },
  });
  if (!payment || !booking.userId) {
    return json({ error: "لا توجد دفعة مرتبطة بهذا الحجز" }, 404);
  }

  const refundAmount = payment.amount; // الكراء + الوديعة كما دُفع فعلاً

  await db.$transaction(async (tx) => {
    await tx.booking.update({
      where: { id: bookingId },
      data: { status: "cancelled", escrowStatus: "refunded" },
    });
    await tx.payment.update({
      where: { id: payment.id },
      data: { escrowStatus: "refunded", status: "refunded" },
    });
    await tx.contract.updateMany({
      where: { bookingId, status: { in: ["draft", "signed"] } },
      data: { status: "expired" },
    });
    await tx.user.update({
      where: { id: booking.userId! },
      data: { walletBalance: { increment: refundAmount } },
    });
    await tx.transaction.create({
      data: {
        userId: booking.userId!,
        type: "ESCROW_REFUNDED",
        amount: refundAmount,
        referenceId: booking.id,
        note: `استرداد إداري كامل (${reason}) — ${refundAmount.toLocaleString("ar-DZ")} دج إلى المحفظة`,
      },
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
        processedBy: user.id,
        notes: "استرداد إداري — ائتمان محفظة فوري",
      },
    });
    await tx.notification.create({
      data: {
        userId: booking.userId!,
        type: "financial",
        title: "استرداد إداري",
        message: `تم استرداد ${refundAmount.toLocaleString("ar-DZ")} دج كاملة إلى محفظتك بقرار إداري (${reason}).`,
      },
    });
  });

  return json({
    booking: { id: booking.id, status: "cancelled", escrowStatus: "refunded" },
    refundAmount,
  });
}
