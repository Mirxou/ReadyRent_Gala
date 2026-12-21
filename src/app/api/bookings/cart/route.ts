import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isKycVerified, kycRequiredResponse } from "@/lib/kyc/kyc-gate";
import { computeDepositHeld, countDays } from "@/lib/payments/escrow";
import { createBookingCore } from "@/lib/bookings/booking-create";

/**
 * GET /api/bookings/cart — عناصر سلة المستخدم مع عرض سعر لكل عنصر.
 * DELETE /api/bookings/cart — تفريغ السلة.
 * POST /api/bookings/cart — إخراج السلة: تحويل كل عنصر إلى حجز pending
 *   عبر النواة الموحّدة (منطق القديم) ثم إزالة العناصر المُخرَجة.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    const items = await db.cartItem.findMany({
      where: { userId: user.id },
      orderBy: { addedAt: "desc" },
      include: {
        product: {
          select: {
            id: true,
            nameAr: true,
            name: true,
            primaryImage: true,
            pricePerDay: true,
            depositAmount: true,
            isAvailable: true,
          },
        },
      },
    });

    const cart = items.map((item) => {
      const pricePerDay = item.pricePerDay ?? item.product?.pricePerDay ?? 0;
      const depositBase = item.product?.depositAmount ?? null;
      let days = 0;
      let rent = 0;
      let deposit = 0;
      if (item.startDate && item.endDate) {
        const start = new Date(`${item.startDate}T00:00:00`);
        const end = new Date(`${item.endDate}T00:00:00`);
        if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end >= start) {
          days = countDays(start, end);
          rent = pricePerDay * days * item.quantity;
          deposit = computeDepositHeld(depositBase, rent);
        }
      }
      return {
        id: item.id,
        productId: item.productId,
        productName:
          item.productName ?? item.product?.nameAr ?? item.product?.name ?? null,
        productImage:
          item.productImage ?? item.product?.primaryImage ?? null,
        pricePerDay,
        isProductAvailable: item.product?.isAvailable ?? false,
        startDate: item.startDate,
        endDate: item.endDate,
        quantity: item.quantity,
        size: item.size,
        color: item.color,
        addedAt: item.addedAt,
        quote: { days, rent, deposit, charge: rent + deposit },
      };
    });

    const totalRent = cart.reduce((s, c) => s + c.quote.rent, 0);
    const totalDeposit = cart.reduce((s, c) => s + c.quote.deposit, 0);

    return NextResponse.json({
      cart,
      summary: {
        count: cart.length,
        totalRent,
        totalDeposit,
        totalCharge: totalRent + totalDeposit,
      },
    });
  } catch (e) {
    logger.error("api/api/bookings/cart", "cart GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تحميل السلة" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    await db.cartItem.deleteMany({ where: { userId: user.id } });
    return NextResponse.json({ cleared: true });
  } catch (e) {
    logger.error("api/api/bookings/cart", "cart DELETE error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تفريغ السلة" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "سجّل الدخول أولاً لإتمام الإخراج" },
        { status: 401 }
      );
    }

    // ── بوابة KYC (15-KYC-KYB): صرف المحفظة مسار مالي/تعاقدي —
    // لا حركة مال بلا هوية موثّقة (روح 18-05 + 05-01، مواءمة topup/booking-create).
    if (!(await isKycVerified(user.id))) {
      return kycRequiredResponse();
    }

    const items = await db.cartItem.findMany({
      where: { userId: user.id },
      orderBy: { addedAt: "asc" },
    });

    if (items.length === 0) {
      return NextResponse.json({ error: "السلة فارغة" }, { status: 400 });
    }

    const created: Array<{
      id: string;
      productName: string | null;
      totalPrice: number;
      days: number;
    }> = [];
    const failures: Array<{
      productName: string | null;
      error: string;
      code?: string;
    }> = [];

    for (const item of items) {
      const result = await createBookingCore({
        userId: user.id,
        productId: item.productId,
        startDate: item.startDate ?? "",
        endDate: item.endDate ?? "",
        quantity: item.quantity,
        size: item.size,
        color: item.color,
        notes: null,
      });

      if (result.ok) {
        created.push({
          id: result.booking.id,
          productName: result.booking.productName,
          totalPrice: result.booking.totalPrice,
          days: result.quote.days,
        });
        // نجح الإخراج → احذف العنصر من السلة
        await db.cartItem.delete({ where: { id: item.id } }).catch(() => {});
      } else {
        failures.push({
          productName: item.productName,
          error: result.error,
          code: result.code,
        });
      }
    }

    if (created.length === 0) {
      return NextResponse.json(
        {
          error: "لم يُنشأ أي حجز من السلة",
          failures,
          created: [],
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      created,
      failures,
      remaining: items.length - created.length,
      nextStep: "pay",
    });
  } catch (e) {
    logger.error("api/api/bookings/cart", "cart checkout error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر إخراج السلة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
