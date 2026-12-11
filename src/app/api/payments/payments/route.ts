import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * GET /api/payments/payments — سجل دفعات المستخدم (منقول من القديم).
 * يشمل اسم المنتج المحجوز لكل دفعة، الأحدث أولاً، بحد 50 دفعة.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول لعرض دفعاتك" }, { status: 401 });
    }

    const payments = await db.payment.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    // Payment لا يملك علاقة مباشرة بـ Booking في المخطط → نجلب أسماء المنتجات
    // للحجوزات المرجعية دفعة واحدة ثم نردّها على كل دفعة.
    const bookingIds = [
      ...new Set(payments.map((p) => p.bookingId).filter((id): id is string => !!id)),
    ];
    const bookings = bookingIds.length
      ? await db.booking.findMany({
          where: { id: { in: bookingIds } },
          select: { id: true, productName: true },
        })
      : [];
    const nameById = new Map(bookings.map((b) => [b.id, b.productName]));

    return NextResponse.json({
      payments: payments.map((p) => ({
        id: p.id,
        bookingId: p.bookingId,
        productName: p.bookingId ? (nameById.get(p.bookingId) ?? null) : null,
        amount: p.amount,
        method: p.method,
        status: p.status,
        escrowStatus: p.escrowStatus,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    console.error("payments history error:", e);
    return NextResponse.json(
      { error: "تعذّر تحميل سجل الدفعات — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
