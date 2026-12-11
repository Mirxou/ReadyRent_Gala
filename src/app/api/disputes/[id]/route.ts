import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { canManageBooking } from "@/lib/booking-core";

// ═══════════════════════════════════════════════════════════════
// GET /api/disputes/[id] — تفاصيل ملف النزاع الكامل
// منقول من التطبيق القديم (donor) مع:
//   • التفويض عبر canManageBooking (صاحب النزاع / بائع المنتج / إدارة)
//   • إصلاح خلل القديم: مقارنة vendorId بمستخدم الجلسة — البائع
//     يُستنتج عبر booking → product → vendor → userId
//   • حقل myRole يحدد دور المشاهد (owner/vendor/admin/staff/none)
//     ودور الجلسة الخام viewerRole لعرض نموذج الفصل للإدارة.
// ملاحظة تخزين الأدلة: رسائل الدليل تُخزّن في DisputeMessage.message
// كسلسلة JSON { kind:"evidence", fileName, dataUrl, note } — الواجهة تفكّها.
// ═══════════════════════════════════════════════════════════════

const CLAIM_LABELS: Record<string, string> = {
  damage: "تلف في المنتج",
  non_delivery: "عدم التسليم",
  quality: "جودة دون الوصف",
  general: "نزاع عام",
};

const STATUS_LABELS: Record<string, string> = {
  filed: "مودع",
  under_review: "قيد المراجعة",
  mediation: "وساطة العدالة",
  appealed: "استئناف",
  resolved: "محسوم",
  closed: "مغلق",
};

/** استخراج البائع المالك لمنتج الحجز (سلسلة product → vendor). */
async function findVendorForBooking(productId: string | null) {
  if (!productId) return null;
  const product = await db.product.findUnique({
    where: { id: productId },
    select: { vendorId: true },
  });
  if (!product?.vendorId) return null;
  return db.vendor.findUnique({
    where: { id: product.vendorId },
    select: { userId: true, nameAr: true, name: true, isVerified: true },
  });
}

const displayName = (u: {
  username: string | null;
  firstName: string | null;
  lastName: string | null;
} | null | undefined) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim() ||
  u?.username ||
  "عضو سيادي";

/** GET /api/disputes/[id] — النزاع + الرسائل (تصاعدياً) + الأطراف + ملخص الحجز + دوري. */
export async function GET(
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
      include: {
        user: {
          select: {
            id: true,
            username: true,
            firstName: true,
            lastName: true,
            role: true,
            isVerified: true,
          },
        },
        booking: true,
        messages: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!dispute) {
      return NextResponse.json({ error: "النزاع غير موجود" }, { status: 404 });
    }

    // التفويض + تحديد دور المشاهد: صاحب النزاع → بائع المنتج → إدارة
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
        { error: "غير مصرّح بالوصول لهذا النزاع" },
        { status: 403 }
      );
    }

    const vendor = await findVendorForBooking(dispute.booking?.productId ?? null);

    // أسماء مرسلي الرسائل (رسائل النظام بلا مرسل)
    const senderIds = [
      ...new Set(
        dispute.messages
          .map((m) => m.senderId)
          .filter((s): s is string => !!s)
      ),
    ];
    const senders = senderIds.length
      ? await db.user.findMany({
          where: { id: { in: senderIds } },
          select: { id: true, username: true, firstName: true, lastName: true },
        })
      : [];
    const senderNames = new Map(senders.map((s) => [s.id, displayName(s)]));

    return NextResponse.json({
      dispute: {
        id: dispute.id,
        title: dispute.title,
        description: dispute.description,
        claimType: dispute.claimType ?? "general",
        claimLabel:
          CLAIM_LABELS[dispute.claimType ?? "general"] ?? CLAIM_LABELS.general,
        status: dispute.status,
        statusLabel: STATUS_LABELS[dispute.status] ?? dispute.status,
        priority: dispute.priority,
        claimedAmount: dispute.claimedAmount,
        createdAt: dispute.createdAt.toISOString(),
        updatedAt: dispute.updatedAt.toISOString(),
        // الطرفان: المستأجر (صاحب النزاع) والمؤجر (بائع منتج الحجز)
        renter: dispute.user
          ? {
              id: dispute.user.id,
              name: displayName(dispute.user),
              role: dispute.user.role,
              isVerified: dispute.user.isVerified,
            }
          : null,
        vendor: vendor
          ? {
              id: vendor.userId,
              name: vendor.nameAr || vendor.name || "مؤجر",
              isVerified: vendor.isVerified,
            }
          : null,
        booking: dispute.booking
          ? {
              id: dispute.booking.id,
              productName: dispute.booking.productName,
              productImage: dispute.booking.productImage,
              startDate: dispute.booking.startDate,
              endDate: dispute.booking.endDate,
              totalPrice: dispute.booking.totalPrice,
              status: dispute.booking.status,
              escrowStatus: dispute.booking.escrowStatus,
            }
          : null,
        // دور المشاهد في هذا النزاع + دور الجلسة الخام (لنموذج الفصل الإداري)
        myRole,
        viewerRole: user.role,
        messages: dispute.messages.map((m) => ({
          id: m.id,
          senderId: m.senderId,
          senderName: m.senderId
            ? senderNames.get(m.senderId) ?? "عضو سيادي"
            : null,
          type: m.type,
          message: m.message,
          createdAt: m.createdAt.toISOString(),
          isMine: m.senderId === user.id,
        })),
      },
    });
  } catch (e) {
    console.error("dispute detail error:", e);
    return NextResponse.json(
      { error: "تعذّر تحميل بيانات النزاع — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
