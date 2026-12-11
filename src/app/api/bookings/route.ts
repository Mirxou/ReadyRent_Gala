import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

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
    });

    return NextResponse.json({
      bookings: bookings.map((b) => ({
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
        createdAt: b.createdAt,
      })),
    });
  } catch (e) {
    console.error("bookings GET error:", e);
    return NextResponse.json(
      { error: "تعذّر تحميل الحجوزات" },
      { status: 500 }
    );
  }
}

/**
 * Create a booking with escrow hold:
 * - validates dates & product availability
 * - computes total = pricePerDay * days
 * - holds the amount from the wallet (ESCROW_HELD transaction)
 * - creates booking + notification
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول أولاً لإتمام الحجز" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const productId = typeof body?.productId === "string" ? body.productId : "";
    const startDate = typeof body?.startDate === "string" ? body.startDate : "";
    const endDate = typeof body?.endDate === "string" ? body.endDate : "";
    const size = typeof body?.size === "string" && body.size ? body.size : null;
    const color = typeof body?.color === "string" && body.color ? body.color : null;
    const notes = typeof body?.notes === "string" ? body.notes.slice(0, 500) : null;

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

    const product = await db.product.findUnique({
      where: { id: productId },
    });
    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }
    if (!product.isAvailable) {
      return NextResponse.json(
        { error: "المنتج غير متاح حالياً — انضم لقائمة الانتظار" },
        { status: 409 }
      );
    }

    // ── Double-booking check (منطق مُستقدم من التطبيق القديم) ──
    // أيام تقويمية شاملة → التداخل يُحسب بحدود مغلقة (lte/gte) لا مفتوحة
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
          error:
            "المنتج محجوز مسبقاً ضمن هذه التواريخ — اختر تواريخ أخرى أو انضم لقائمة الانتظار",
        },
        { status: 409 }
      );
    }

    const days = Math.max(
      1,
      Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1
    );
    const totalPrice = product.pricePerDay * days;

    if (user.walletBalance < totalPrice) {
      return NextResponse.json(
        {
          error: `رصيد المحفظة غير كافٍ — المطلوب ${DZD(totalPrice)} ورصيدك ${DZD(user.walletBalance)}`,
        },
        { status: 402 }
      );
    }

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
        escrowStatus: "held",
        quantity: 1,
        size,
        color,
        notes,
      },
    });

    // Deduct from wallet + ledger the escrow hold, atomically
    await db.$transaction([
      db.user.update({
        where: { id: user.id },
        data: { walletBalance: { decrement: totalPrice } },
      }),
      db.transaction.create({
        data: {
          userId: user.id,
          type: "ESCROW_HELD",
          amount: totalPrice,
          referenceId: booking.id,
          note: `ضمان محتجز عن حجز «${product.nameAr}» لمدة ${days} يوم`,
        },
      }),
    ]);

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "booking",
          title: "تم استلام طلب الحجز",
          message: `تم احتجاز ${DZD(totalPrice)} في الضمان لمدة ${days} يوم — سيتم التأكيد من طرف البائع.`,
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
      walletBalance: user.walletBalance - totalPrice,
    });
  } catch (e) {
    console.error("booking POST error:", e);
    return NextResponse.json(
      { error: "تعذّر إنشاء الحجز — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
