import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * GET /api/admin/bookings — كل الحجوزات (منقول من النسخة القديمة).
 * الدخول محصور بـ admin/staff. الأحدث أولاً بسقف 100، مع اسم المستأجر
 * واسم المنتج والحالة وحالة الضمان والمبلغ الإجمالي. مرشّح حالة اختياري
 * ?status= (منطق المانح دون ترقيم الصفحات).
 */
const BOOKING_STATUS_LABELS: Record<string, string> = {
  pending: "قيد الانتظار",
  confirmed: "مؤكّد",
  active: "جارٍ الآن",
  completed: "مكتمل",
  cancelled: "ملغى",
};

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (user.role !== "admin" && user.role !== "staff") {
      return NextResponse.json(
        { error: "هذه الواجهة مخصّصة للإدارة" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const status = (searchParams.get("status") ?? "").trim();
    const where: { status?: string } = {};
    if (status) where.status = status;

    const [bookings, total] = await Promise.all([
      db.booking.findMany({
        where,
        include: {
          user: {
            select: { id: true, username: true, firstName: true, lastName: true, email: true },
          },
          product: { select: { id: true, name: true, nameAr: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      db.booking.count({ where }),
    ]);

    return NextResponse.json({
      bookings: bookings.map((b) => ({
        id: b.id,
        renter:
          b.user?.username ||
          [b.user?.firstName, b.user?.lastName].filter(Boolean).join(" ") ||
          b.user?.email ||
          "زبون",
        productName: b.productName ?? b.product?.nameAr ?? b.product?.name ?? "—",
        startDate: b.startDate,
        endDate: b.endDate,
        totalPrice: b.totalPrice,
        status: b.status,
        statusAr: BOOKING_STATUS_LABELS[b.status] ?? b.status,
        escrowStatus: b.escrowStatus,
        createdAt: b.createdAt.toISOString(),
      })),
      total,
    });
  } catch (e) {
    console.error("admin bookings GET error:", e);
    return NextResponse.json(
      { error: "تعذّر جلب الحجوزات" },
      { status: 500 }
    );
  }
}
