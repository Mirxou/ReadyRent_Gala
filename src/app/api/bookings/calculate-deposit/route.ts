import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { computeDepositHeld, countDays } from "@/lib/escrow";

/**
 * GET /api/bookings/calculate-deposit — عرض مالي فوري (حرفي من القديم):
 * total_amount (الكراء)، deposit_amount (وديعة المنتج أو 30% سيادية)،
 * total_charged = ceil(الكراء) + الوديعة — ما يُخصم من المحفظة فعلاً.
 */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const productId = sp.get("product_id") ?? sp.get("productId") ?? "";
    const startDate = sp.get("start_date") ?? sp.get("startDate") ?? "";
    const endDate = sp.get("end_date") ?? sp.get("endDate") ?? "";

    if (!productId || !startDate || !endDate) {
      return NextResponse.json(
        { error: "product_id و start_date و end_date مطلوبة" },
        { status: 400 }
      );
    }

    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
      return NextResponse.json({ error: "تواريخ غير صالحة" }, { status: 400 });
    }

    const product = await db.product.findUnique({
      where: { id: productId },
      select: { pricePerDay: true, depositAmount: true, isAvailable: true },
    });
    if (!product) {
      return NextResponse.json({ error: "المنتج غير موجود" }, { status: 404 });
    }

    const days = countDays(start, end);
    const totalAmount = product.pricePerDay * days;
    const depositMode =
      product.depositAmount && product.depositAmount > 0
        ? "PRODUCT_OVERRIDE"
        : "SOVEREIGN_30";
    const depositAmount = computeDepositHeld(product.depositAmount, totalAmount);

    return NextResponse.json({
      days,
      total_amount: totalAmount,
      deposit_amount: depositAmount,
      deposit_percentage: depositMode === "PRODUCT_OVERRIDE" ? null : 30,
      deposit_mode: depositMode,
      remaining_at_pickup: Math.max(0, totalAmount - depositAmount),
      total_charged: Math.ceil(totalAmount) + depositAmount,
      breakdown: {
        rental_fee: totalAmount,
        security_deposit: depositAmount,
      },
    });
  } catch (e) {
    console.error("calculate-deposit error:", e);
    return NextResponse.json({ error: "تعذّر حساب الملف المالي" }, { status: 500 });
  }
}
