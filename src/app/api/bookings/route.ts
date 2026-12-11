import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { computeDepositHeld, computeRefundPolicy, countDays } from "@/lib/escrow";

const DZD = (n: number) => `${n.toLocaleString("ar-DZ")} دج`;

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    const bookings = await db.booking.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        product: { select: { id: true, nameAr: true, rating: true, vendorId: true } },
        contracts: { select: { id: true, status: true, signedAt: true } },
      },
    });

    const payments = await db.payment.findMany({
      where: { bookingId: { in: bookings.map((b) => b.id) } },
      orderBy: { createdAt: "desc" },
    });
    const paymentByBooking = new Map<string, (typeof payments)[number]>();
    for (const p of payments) {
      if (p.bookingId && !paymentByBooking.has(p.bookingId)) {
        paymentByBooking.set(p.bookingId, p);
      }
    }

    const myReviews = await db.review.findMany({
      where: { userId: user.id, bookingId: { in: bookings.map((b) => b.id) } },
      select: { bookingId: true, status: true },
    });
    const reviewedBookings = new Set(myReviews.map((r) => r.bookingId));

    return NextResponse.json({
      bookings: bookings.map((b) => {
        const payment = paymentByBooking.get(b.id) ?? null;
        const policy = computeRefundPolicy(b.startDate, b.totalPrice);
        const contract = b.contracts[0] ?? null;
        return {
          id: b.id,
          productName: b.productName,
          productImage: b.productImage,
          startDate: b.startDate,
          endDate: b.endDate,
          totalPrice: b.totalPrice,
          status: b.status,
          escrowStatus: b.escrowStatus,
          quantity: b.quantity,
          size: b.size,
          color: b.color,
          notes: b.notes,
          createdAt: b.createdAt,
          // معلومات الدفع والوديعة (مأخوذة من الدفعة الفعلية)
          paidAmount: payment?.amount ?? 0,
          depositAmount: payment ? Math.max(0, payment.amount - b.totalPrice) : 0,
          paymentStatus: payment?.status ?? null,
          // العقد
          contract: contract
            ? { id: contract.id, status: contract.status, signedAt: contract.signedAt }
            : null,
          // معاينة سياسة الإلغاء (حساب خادمي — لا ثقة بالعميل)
          canCancel:
            ["pending", "confirmed", "active"].includes(b.status) && policy.canCancel,
          refundPercent: policy.refundPercent,
          // هل قيّم المستخدم هذا الحجز؟
          hasReviewed: reviewedBookings.has(b.id),
        };
      }),
    });
  } catch (e) {
    console.error("bookings GET error:", e);
    return NextResponse.json({ error: "تعذّر تحميل الحجوزات" }, { status: 500 });
  }
}

/**
 * إنشاء حجز — حرفي من القديم: يُنشأ pending/none بلا خصم مالي.
 * السداد خطوة منفصلة (pay) تحاكي جلسة Chargily: confirmed + held + عقد.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "سجّل الدخول أولاً لإتمام الحجز" },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    const productId = typeof body?.productId === "string" ? body.productId : "";
    const startDate = typeof body?.startDate === "string" ? body.startDate : "";
    const endDate = typeof body?.endDate === "string" ? body.endDate : "";
    const size = typeof body?.size === "string" && body.size ? body.size : null;
    const color = typeof body?.color === "string" && body.color ? body.color : null;
    const notes =
      typeof body?.notes === "string" ? body.notes.slice(0, 500) : null;

    if (!productId || !startDate || !endDate) {
      return NextResponse.json(
        { error: "بيانات الحجز ناقصة (المنتج والتواريخ مطلوبة)" },
        { status: 400 }
      );
    }

    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
      return NextResponse.json(
        { error: "تواريخ غير صالحة — تاريخ النهاية يجب أن يكون بعد البداية" },
        { status: 400 }
      );
    }

    const product = await db.product.findUnique({ where: { id: productId } });
    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }
    if (!product.isAvailable) {
      return NextResponse.json(
        { error: "المنتج غير متاح حالياً — انضم لقائمة الانتظار", code: "UNAVAILABLE" },
        { status: 409 }
      );
    }

    // فحص التأجير المزدوج — أيام تقويمية بحدود مغلقة (منطق القديم)
    const conflicting = await db.booking.count({
      where: {
        productId: product.id,
        status: { in: ["pending", "confirmed", "active"] },
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
    });
    if (conflicting > 0) {
      return NextResponse.json(
        {
          error: "المنتج محجوز مسبقاً ضمن هذه التواريخ — اختر تواريخ أخرى أو انضم لقائمة الانتظار",
          code: "DATE_CONFLICT",
        },
        { status: 409 }
      );
    }

    // سعر خادمي بالغ الأسبقية — عدد الأيام حرفي من القديم ceil(الفرق/يوم)
    const days = countDays(start, end);
    const totalPrice = product.pricePerDay * days;
    const deposit = computeDepositHeld(product.depositAmount, totalPrice);

    const booking = await db.booking.create({
      data: {
        userId: user.id,
        productId: product.id,
        productName: product.nameAr,
        productImage: product.primaryImage,
        startDate,
        endDate,
        totalPrice,
        status: "pending",
        escrowStatus: "none",
        quantity: 1,
        size,
        color,
        notes,
      },
    });

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "booking",
          title: "تم استلام طلب الحجز",
          message: `حجز «${product.nameAr ?? "منتج"}» لمدة ${days} يوم بقيمة ${DZD(totalPrice)} — أكمل السداد من المحفظة لتأكيده.`,
        },
      })
      .catch(() => {});

    return NextResponse.json({
      booking: {
        id: booking.id,
        productName: booking.productName,
        totalPrice: booking.totalPrice,
        status: booking.status,
        escrowStatus: booking.escrowStatus,
      },
      quote: {
        days,
        rent: totalPrice,
        deposit,
        charge: totalPrice + deposit,
      },
      nextStep: "pay",
    });
  } catch (e) {
    console.error("booking POST error:", e);
    return NextResponse.json(
      { error: "تعذّر إنشاء الحجز — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
