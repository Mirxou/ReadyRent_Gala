import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { isStaff } from "@/lib/roles";
import {
  RETURN_STATUSES,
  RETURN_STATUS_LABELS_AR,
  type ReturnStatus,
} from "@/lib/returns/state-machine";

/**
 * المرتجعات (J2 — Phase J):
 * GET — المستأجر يرى مرتجعاته فقط | الطاقم (admin/staff) يرى الطابور
 * الكامل مع فلتر ?status= وعدّادات وبيانات صاحب الطلب (نمط طابور
 * مطالبات التأمين H3) | POST — طلب إرجاع على حجز مملوك (منع التكرار النشط).
 */

/** صف آمن للعرض (بلا أعمدة ثِقل) — المصدر الوحيد للتسميات آلة الحالات. */
function returnRowShape(r: {
  id: string;
  bookingId: string | null;
  bookingRef: string | null;
  reason: string | null;
  description: string | null;
  status: string;
  note: string | null;
  createdAt: Date;
  productName?: string | null;
  userName?: string | null;
  userEmail?: string | null;
}) {
  return {
    id: r.id,
    bookingId: r.bookingId,
    bookingRef: r.bookingRef,
    productName: r.productName ?? null,
    reason: r.reason,
    description: r.description,
    status: r.status,
    statusAr: RETURN_STATUS_LABELS_AR[r.status as ReturnStatus] ?? r.status,
    note: r.note,
    createdAt: r.createdAt,
    ...(r.userName !== undefined ? { userName: r.userName } : {}),
    ...(r.userEmail !== undefined ? { userEmail: r.userEmail } : {}),
  };
}

export async function GET(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    // ── الطاقم: الطابور الكامل مع فلتر ?status= (نمط طابور H3) ──
    if (isStaff(user.role)) {
      const statusParam = new URL(req.url).searchParams.get("status");
      const status = (RETURN_STATUSES as readonly string[]).includes(statusParam ?? "")
        ? (statusParam as ReturnStatus)
        : undefined;

      const [rows, counts] = await Promise.all([
        db.returnRequest.findMany({
          where: status ? { status } : undefined,
          orderBy: { createdAt: "desc" },
          take: 50,
          include: {
            booking: { select: { id: true, productName: true } },
            user: {
              select: { id: true, email: true, firstName: true, lastName: true },
            },
          },
        }),
        db.returnRequest.groupBy({ by: ["status"], _count: { _all: true } }),
      ]);

      return NextResponse.json({
        returns: rows.map((r) =>
          returnRowShape({
            id: r.id,
            bookingId: r.bookingId,
            bookingRef: r.bookingRef,
            reason: r.reason,
            description: r.description,
            status: r.status,
            note: r.note,
            createdAt: r.createdAt,
            productName: r.booking?.productName ?? null,
            userName: r.user
              ? [r.user.firstName, r.user.lastName].filter(Boolean).join(" ") ||
                r.user.email
              : "مستخدم محذوف",
            userEmail: r.user?.email ?? null,
          })
        ),
        counts: Object.fromEntries(
          counts.map((c) => [c.status, c._count._all])
        ),
      });
    }

    // ── المستأجر: مرتجعاته فقط (نفس العقد القديم + note) ──
    const returns = await db.returnRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { booking: { select: { id: true, productName: true } } },
    });
    return NextResponse.json({
      returns: returns.map((r) =>
        returnRowShape({
          id: r.id,
          bookingId: r.bookingId,
          bookingRef: r.bookingRef,
          reason: r.reason,
          description: r.description,
          status: r.status,
          note: r.note,
          createdAt: r.createdAt,
          productName: r.booking?.productName ?? null,
        })
      ),
    });
  } catch (e) {
    logger.error("api/returns", "returns GET error:", { error: errorMessage(e) });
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
    await db.notification.createMany({ data: notifies }).catch(bestEffort("notification", "best-effort notification failed"));

    return NextResponse.json(
      { returnRequest: { id: record.id, status: record.status } },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/returns", "returns POST error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر إنشاء طلب الإرجاع" }, { status: 500 });
  }
}
