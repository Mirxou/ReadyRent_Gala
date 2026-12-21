import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";

/**
 * المرتجعات (حرفي من القديم):
 * GET — مرتجعاتي | POST — طلب إرجاع على حجز مملوك (منع التكرار النشط).
 */
export async function GET(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const returns = await db.returnRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { booking: { select: { id: true, productName: true } } },
    });
    return NextResponse.json({
      returns: returns.map((r) => ({
        id: r.id,
        bookingId: r.bookingId,
        bookingRef: r.bookingRef,
        productName: r.booking?.productName ?? null,
        reason: r.reason,
        description: r.description,
        status: r.status,
        statusAr:
          r.status === "pending"
            ? "قيد المراجعة"
            : r.status === "approved"
              ? "مقبول"
              : r.status === "rejected"
                ? "مرفوض"
                : "مكتمل",
        createdAt: r.createdAt,
      })),
    });
  } catch (e) {
    logger.error("api/returns", "returns GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تحميل المرتجعات" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const body = await req.json().catch(() => null);
    const bookingId = typeof body?.bookingId === "string" ? body.bookingId : "";
    const reason = typeof body?.reason === "string" ? body.reason.slice(0, 120) : "";
    const description =
      typeof body?.description === "string" ? body.description.slice(0, 800) : null;

    if (!bookingId || !reason) {
      return NextResponse.json(
        { error: "الحجز وسبب الإرجاع مطلوبان" },
        { status: 400 }
      );
    }

    const booking = await db.booking.findUnique({ where: { id: bookingId } });
    if (!booking || booking.userId !== user.id) {
      return NextResponse.json({ error: "الحجز غير موجود" }, { status: 404 });
    }
    if (!["confirmed", "active", "completed"].includes(booking.status)) {
      return NextResponse.json(
        { error: "طلب الإرجاع يخصّ حجزاً مؤكداً أو نشطاً أو مكتمل" },
        { status: 400 }
      );
    }

    const active = await db.returnRequest.findFirst({
      where: { bookingId, status: { in: ["pending", "approved"] } },
    });
    if (active) {
      return NextResponse.json(
        { error: "يوجد طلب إرجاع نشط لهذا الحجز بالفعل" },
        { status: 409 }
      );
    }

    const record = await db.returnRequest.create({
      data: {
        userId: user.id,
        bookingId,
        bookingRef: booking.id.slice(-8).toUpperCase(),
        reason,
        description,
      },
    });

    // إشعار المستأجر + البائع المرتبط إن وُجد له حساب
    const notifies: { userId: string; type: string; title: string; message: string }[] = [
      {
        userId: user.id,
        type: "system",
        title: "تم استلام طلب الإرجاع",
        message: `طلب إرجاع حجز «${booking.productName ?? "منتج"}» قيد المعالجة — سنتواصل معك.`,
      },
    ];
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
        if (vendor?.userId) {
          notifies.push({
            userId: vendor.userId,
            type: "asset",
            title: "طلب إرجاع جديد",
            message: `طلب زبون إرجاع «${booking.productName ?? "منتج"}» — راجع الطلب من لوحة النزاعات.`,
          });
        }
      }
    }
    await db.notification.createMany({ data: notifies }).catch((e) => logger.error("notification", "best-effort notification failed", { error: e instanceof Error ? e.message : String(e) }));

    return NextResponse.json(
      { returnRequest: { id: record.id, status: record.status } },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/returns", "returns POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر إنشاء طلب الإرجاع" }, { status: 500 });
  }
}
