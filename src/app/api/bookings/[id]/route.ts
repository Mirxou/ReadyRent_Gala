import { NextRequest, NextResponse } from "next/server";
import { bestEffort, errorMessage, logger } from "@/lib/logger";
import { formatDZD } from "@/lib/dzd";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { ensureContract } from "@/lib/bookings/booking-core";
import { resolveBookingAccess } from "@/lib/bookings/booking-access";
import { computeRefundPolicy } from "@/lib/payments/escrow";

/**
 * GET /api/bookings/[id] — تفاصيل الحجز الكاملة (حرفي من القديم):
 * المنتج + البائع + الدفعة + العقد + معاينة سياسة الإلغاء.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { id } = await params;

    const booking = await db.booking.findUnique({
      where: { id },
      include: {
        product: {
          select: {
            id: true,
            nameAr: true,
            name: true,
            primaryImage: true,
            pricePerDay: true,
            rating: true,
            vendorId: true,
          },
        },
        contracts: { orderBy: { createdAt: "desc" } },
        reviews: { where: { userId: user.id }, select: { id: true, rating: true, comment: true, status: true } },
      },
    });
    if (!booking) {
      return NextResponse.json({ error: "الحجز غير موجود" }, { status: 404 });
    }

    const authz = await resolveBookingAccess(user.id, booking);
    if (!authz.allowed) {
      return NextResponse.json({ error: "غير مصرّح بالوصول لهذا الحجز" }, { status: 403 });
    }

    const payment = await db.payment.findFirst({
      where: { bookingId: id },
      orderBy: { createdAt: "desc" },
    });

    const vendor = booking.product?.vendorId
      ? await db.vendor.findUnique({
          where: { id: booking.product.vendorId },
          select: { id: true, nameAr: true, name: true, rating: true, isVerified: true, commissionRate: true },
        })
      : null;

    const policy = computeRefundPolicy(booking.startDate, Number(booking.totalPrice));
    const deposit = payment ? Math.max(0, Number(payment.amount) - Number(booking.totalPrice)) : 0;
    const contract = booking.contracts[0] ?? null;

    return NextResponse.json({
      booking: {
        id: booking.id,
        productName: booking.productName,
        productImage: booking.productImage,
        startDate: booking.startDate,
        endDate: booking.endDate,
        totalPrice: booking.totalPrice,
        status: booking.status,
        escrowStatus: booking.escrowStatus,
        quantity: booking.quantity,
        size: booking.size,
        color: booking.color,
        notes: booking.notes,
        createdAt: booking.createdAt,
        hasInsurance: booking.hasInsurance,
      },
      product: booking.product
        ? {
            id: booking.product.id,
            nameAr: booking.product.nameAr ?? booking.product.name,
            primaryImage: booking.product.primaryImage,
            pricePerDay: booking.product.pricePerDay,
            rating: booking.product.rating,
          }
        : null,
      vendor: vendor
        ? {
            id: vendor.id,
            nameAr: vendor.nameAr ?? vendor.name,
            rating: vendor.rating,
            isVerified: vendor.isVerified,
            commissionRate: vendor.commissionRate,
          }
        : null,
      payment: payment
        ? {
            id: payment.id,
            amount: payment.amount,
            method: payment.method,
            status: payment.status,
            escrowStatus: payment.escrowStatus,
            createdAt: payment.createdAt,
          }
        : null,
      deposit,
      contract: contract
        ? {
            id: contract.id,
            status: contract.status,
            signedAt: contract.signedAt,
            hasHash: !!contract.contractHash,
          }
        : null,
      myReview: booking.reviews[0] ?? null,
      cancellationPolicy: policy,
      canCancel: ["pending", "confirmed", "active"].includes(booking.status) && policy.canCancel,
      viewerRole: authz.role,
    });
  } catch (e) {
    logger.error("api/bookings/[id]", "booking detail GET error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر تحميل تفاصيل الحجز" }, { status: 500 });
  }
}

/**
 * PATCH /api/bookings/[id] — تحرير حجز معلّق (من القديم بتحسينات الجديد):
 * • المالك فقط + الحالة `pending` فقط (الحجوزات المسددة/المؤكدة تحفظ اتساق الدفع).
 * • السعر يُحسب خادميًا حصرًا (pricePerDay × أيام × كمية) — لا ثقة بالعميل.
 * • فحص تعارض التواريخ ضد حجوزات أخرى مفتوحة لنفس المنتج (باستثناء هذا الحجز).
 * • حجز الباقة (بلا productId): تعديل الملاحظات/المقاس/اللون فقط.
 * • عقد المسودة يُحذف ويُعاد توليده ليعكس التواريخ الجديدة.
 * status / escrowStatus لا يعدَّلان هنا أبدًا (مسارات مخصصة).
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { id } = await params;

    const booking = await db.booking.findUnique({
      where: { id },
      include: {
        product: { select: { id: true, pricePerDay: true, depositAmount: true, isAvailable: true } },
      },
    });
    if (!booking) {
      return NextResponse.json({ error: "الحجز غير موجود" }, { status: 404 });
    }
    if (booking.userId !== user.id) {
      return NextResponse.json({ error: "غير مصرّح بالوصول لهذا الحجز" }, { status: 403 });
    }
    if (booking.status !== "pending") {
      return NextResponse.json(
        { error: "لا يمكن تعديل حجز غير معلّق — ألغِ الحجز وأعد حجزه من جديد" },
        { status: 409 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }

    // حماية المسارات المخصصة للحالة والضمان
    if (body.status !== undefined || body.escrowStatus !== undefined) {
      return NextResponse.json(
        { error: "تغيير الحالة/الضمان يتم عبر المسارات المخصصة لهما" },
        { status: 400 }
      );
    }

    // العقد house: camelCase حصراً (بدون قيود snake_case قديمة — لا مرسل).
    const startDate = body.startDate;
    const endDate = body.endDate;
    const quantity = body.quantity;
    const wantsSchedule = startDate !== undefined || endDate !== undefined || quantity !== undefined;

    if (wantsSchedule && !booking.productId) {
      return NextResponse.json(
        { error: "حجز الباقة يُنشأ بتواريخه النهائية — يمكن تعديل الملاحظات فقط" },
        { status: 409 }
      );
    }

    // ── التحقق من التواريخ والكمية ──
    const newStart = startDate ?? booking.startDate;
    const newEnd = endDate ?? booking.endDate;
    const newQty =
      quantity !== undefined
        ? Number.isInteger(quantity) && quantity >= 1 && quantity <= 20
          ? quantity
          : -1
        : booking.quantity ?? 1;

    if (newQty === -1) {
      return NextResponse.json(
        { error: "الكمية يجب أن تكون عددًا صحيحًا بين 1 و 20" },
        { status: 400 }
      );
    }

    const start = new Date(`${newStart}T00:00:00`);
    const end = new Date(`${newEnd}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
      return NextResponse.json(
        { error: "تواريخ غير صالحة — النهاية بعد البداية" },
        { status: 400 }
      );
    }

    // ── فحص تعارض التواريخ (باستثناء هذا الحجز) ──
    if (wantsSchedule && booking.productId) {
      const conflicting = await db.booking.count({
        where: {
          productId: booking.productId,
          status: { in: ["pending", "confirmed", "active"] },
          startDate: { lt: newEnd },
          endDate: { gt: newStart },
          id: { not: booking.id },
        },
      });
      if (conflicting > 0) {
        return NextResponse.json(
          { error: "المنتج محجوز ضمن هذه التواريخ — اختر تواريخ أخرى", code: "DATE_CONFLICT" },
          { status: 409 }
        );
      }
    }

    // ── السعر خادميًا (السعر اليومي × عدد الأيام × الكمية) ──
    let totalPrice = Number(booking.totalPrice); // Number(): درع Phase L (bigint على PG)
    if (wantsSchedule && booking.productId && booking.product) {
      const pricePerDay = booking.product.pricePerDay;
      if (pricePerDay == null || pricePerDay < 0) {
        return NextResponse.json({ error: "تسعير المنتج غير صالح" }, { status: 400 });
      }
      const days = Math.max(
        1,
        Math.ceil((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000))
      );
      totalPrice = Number(pricePerDay) * days * newQty;
    }

    const updateData: Record<string, unknown> = {
      startDate: newStart,
      endDate: newEnd,
      quantity: newQty,
      totalPrice,
    };
    if (body.notes !== undefined && typeof body.notes === "string") {
      updateData.notes = body.notes.slice(0, 500);
    }
    if (typeof body.size === "string") updateData.size = body.size || null;
    if (typeof body.color === "string") updateData.color = body.color || null;

    // CAS البيتي: الكتابة مشروطة بـstatus:'pending' — إن سبقناها مسار
    // السداد (pending→confirmed) فالكتابة تُرجع 0 ونبطل التعديل بـ409
    // بدل كتابة فوق حجز مدفوع (نمط updateMany الشرطي الموحد).
    const claimed = await db.booking.updateMany({
      where: { id: booking.id, status: "pending" },
      data: updateData,
    });
    if (claimed.count === 0) {
      return NextResponse.json(
        { error: "لا يمكن تعديل حجز غير معلّق — ألغِ الحجز وأعد حجزه من جديد" },
        { status: 409 }
      );
    }

    // ── إعادة توليد عقد المسودة ليعكس التواريخ الجديدة ──
    const draftContracts = await db.contract.findMany({
      where: { bookingId: booking.id, status: "draft" },
      select: { id: true },
    });
    if (draftContracts.length > 0) {
      await db.contract.deleteMany({ where: { id: { in: draftContracts.map((c) => c.id) } } });
    }
    await ensureContract(booking.id).catch((e) => logger.error("api/ensureContract failed for " + booking.id, errorMessage(e)));

    await db.notification.create({
      data: {
        userId: user.id,
        type: "booking_update",
        title: "تم تعديل حجزك",
        message: `عُدّل حجز «${booking.productName}» — السعر الآن ${formatDZD(Number(totalPrice))}`,
      },
    }).catch(bestEffort("api/bookings/[id]", "best-effort booking update notification failed"));

    return NextResponse.json({
      booking: {
        id: booking.id,
        startDate: newStart,
        endDate: newEnd,
        quantity: newQty,
        totalPrice,
        status: booking.status, // pending — CAS ناجح يعني الحالة لم تُمس
      },
      message: "تم تعديل الحجز بنجاح",
    });
  } catch (e) {
    logger.error("api/bookings/[id]", "booking PATCH error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر تعديل الحجز" }, { status: 500 });
  }
}
