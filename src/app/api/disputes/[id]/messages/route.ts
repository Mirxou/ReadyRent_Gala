import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { canManageBooking } from "@/lib/booking-core";

// ═══════════════════════════════════════════════════════════════
// POST /api/disputes/[id]/messages — إضافة رسالة إلى نزاع
// منقول من donor مع:
//   • حد المحتوى 1..2000 حرفاً (حدّ هذه المنصة — القديم 5000)
//   • أول رسالة طرفية تنقل النزاع filed → under_review (منطق القديم)
//   • إصلاح إشعار البائع: يذهب إلى userId مالك سجل البائع وليس vendorId
// ═══════════════════════════════════════════════════════════════

const MAX_CONTENT = 2000;

/** مستخدم البائع المالك لمنتج الحجز (لإشعار الطرف المقابل). */
async function findVendorUserId(productId: string | null) {
  if (!productId) return null;
  const product = await db.product.findUnique({
    where: { id: productId },
    select: { vendorId: true },
  });
  if (!product?.vendorId) return null;
  const vendor = await db.vendor.findUnique({
    where: { id: product.vendorId },
    select: { userId: true },
  });
  return vendor?.userId ?? null;
}

/** POST — طرف النزاع فقط (صاحبه / بائع المنتج / إدارة). */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }
    const { id } = await params;

    const dispute = await db.dispute.findUnique({
      where: { id },
      include: { booking: true },
    });
    if (!dispute) {
      return NextResponse.json({ error: "النزاع غير موجود" }, { status: 404 });
    }

    // التفويض: صاحب النزاع / بائع منتج الحجز / إدارة — عبر canManageBooking
    let myRole: "owner" | "vendor" | "admin" | "staff" | "none" = "none";
    if (dispute.userId === user.id || dispute.booking?.userId === user.id) {
      myRole = "owner";
    } else {
      const authz = await canManageBooking(
        user.id,
        dispute.booking ?? { userId: null, productId: null }
      );
      if (authz.allowed) {
        if (authz.as === "vendor") myRole = "vendor";
        else myRole = user.role === "staff" ? "staff" : "admin";
      }
    }
    if (myRole === "none") {
      return NextResponse.json(
        { error: "غير مصرّح بإضافة رسالة إلى هذا النزاع" },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    const content =
      typeof body?.content === "string" ? body.content.trim() : "";

    if (!content) {
      return NextResponse.json(
        { error: "محتوى الرسالة مطلوب" },
        { status: 400 }
      );
    }
    if (content.length > MAX_CONTENT) {
      return NextResponse.json(
        { error: `الرسالة طويلة جداً (الحد الأقصى ${MAX_CONTENT} حرفاً)` },
        { status: 400 }
      );
    }

    const message = await db.disputeMessage.create({
      data: {
        disputeId: id,
        senderId: user.id,
        type: "message", // رسالة طرفية — ليست نظامية
        message: content,
      },
    });

    // أول مراسلة طرفية تنقل الحالة filed → under_review (منطق القديم)
    let disputeStatus = dispute.status;
    if (dispute.status === "filed") {
      disputeStatus = "under_review";
      await db.dispute.update({
        where: { id },
        data: { status: "under_review" },
      });
    }

    // إشعار الطرف المقابل (وإن أرسلت الإدارة تُشعر الطرفين)
    const recipients: string[] = [];
    const vendorUserId = await findVendorUserId(
      dispute.booking?.productId ?? null
    );
    if (myRole === "owner") {
      if (vendorUserId) recipients.push(vendorUserId);
    } else if (myRole === "vendor") {
      if (dispute.userId) recipients.push(dispute.userId);
    } else {
      // إدارة → الطرفان
      if (dispute.userId) recipients.push(dispute.userId);
      if (vendorUserId && !recipients.includes(vendorUserId)) {
        recipients.push(vendorUserId);
      }
    }
    for (const recipientId of recipients) {
      await db.notification
        .create({
          data: {
            userId: recipientId,
            type: "system",
            title: "رسالة جديدة في النزاع",
            message: `تم إضافة رسالة جديدة في نزاع${dispute.title ? ` «${dispute.title}»` : ""}`,
          },
        })
        .catch(() => {});
    }

    return NextResponse.json(
      {
        message: {
          id: message.id,
          disputeId: message.disputeId,
          senderId: message.senderId,
          type: message.type,
          message: message.message,
          createdAt: message.createdAt.toISOString(),
        },
        disputeStatus,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("dispute message error:", e);
    return NextResponse.json(
      { error: "تعذّر إرسال الرسالة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
