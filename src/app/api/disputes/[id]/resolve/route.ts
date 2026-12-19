import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";
import { checkEscrowRateLimit } from "@/lib/rate-limiter";

// ═══════════════════════════════════════════════════════════════
// POST /api/disputes/[id]/resolve — الفصل في نزاع (إدارة فقط)
// منقول من donor حرفياً مع تكييفات موثّقة:
//   • enum القرار من donor: approved | rejected (لا عمود resolution في
//     المخطط) — القرار يُسجَّل في رسالة نظام + الحالة → resolved،
//     وresolvedAt يساوي updatedAt بعد التحديث (لا عمود مستقل).
//   • الجسم { resolution, note? } — القديم استخدم decision_note.
//   • إصلاح إشعار البائع: يُرسل إلى userId مالك سجل البائع وليس vendorId.
//   • حد عمليات الضمان checkEscrowRateLimit (10/دقيقة/مستخدم).
// ═══════════════════════════════════════════════════════════════

const VALID_RESOLUTIONS = ["approved", "rejected"] as const;
const RESOLVABLE_STATUSES = ["filed", "under_review", "mediation", "appealed"];
const MAX_NOTE = 500;

/** مستخدم البائع المالك لمنتج الحجز (لإشعاره بالفصل). */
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

/** POST — إدارة فقط (admin/staff) + حد الضمان. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }
    if (!isStaff(user.role)) {
      return NextResponse.json(
        { error: "هذا الإجراء للمشرفين فقط" },
        { status: 403 }
      );
    }

    // حد عمليات الضمان — عمليات الفصل تُعامل كعمليات حساسة على الأموال
    const rateCheck = await checkEscrowRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "تجاوزت حد عمليات الفصل — انتظر قليلاً ثم حاول مجدداً" },
        { status: 429 }
      );
    }

    const { id } = await params;

    const dispute = await db.dispute.findUnique({
      where: { id },
      include: { booking: true },
    });
    if (!dispute) {
      return NextResponse.json({ error: "النزاع غير موجود" }, { status: 404 });
    }

    if (!RESOLVABLE_STATUSES.includes(dispute.status)) {
      return NextResponse.json(
        { error: `لا يمكن الفصل في نزاع بحالة «${dispute.status}»` },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    const resolution = body?.resolution;
    if (
      typeof resolution !== "string" ||
      !VALID_RESOLUTIONS.includes(resolution as (typeof VALID_RESOLUTIONS)[number])
    ) {
      return NextResponse.json(
        { error: 'قرار الفصل يجب أن يكون "approved" أو "rejected"' },
        { status: 400 }
      );
    }
    const note =
      typeof body?.note === "string" ? body.note.trim().slice(0, MAX_NOTE) : "";

    const previousStatus = dispute.status;

    // الفصل: تحديث الحالة + رسالتا نظام (الحكم ثم تغيّر الحالة) — حرفي القديم
    const updated = await db.dispute.update({
      where: { id },
      data: { status: "resolved" },
    });
    await db.disputeMessage.create({
      data: {
        disputeId: id,
        senderId: user.id,
        type: "system",
        message: `تم الفصل في النزاع: ${resolution === "approved" ? "مقبول" : "مرفوض"}.${note ? ` السبب: ${note}` : ""}`,
      },
    });
    await db.disputeMessage.create({
      data: {
        disputeId: id,
        type: "system",
        message: `تم تغيير حالة النزاع من "${previousStatus}" إلى "resolved"`,
      },
    });

    // إشعار الطرفين: صاحب النزاع + البائع المالك لمنتج الحجز (بلا تكرار)
    const recipients = new Set<string>();
    if (dispute.userId) recipients.add(dispute.userId);
    const vendorUserId = await findVendorUserId(
      dispute.booking?.productId ?? null
    );
    if (vendorUserId) recipients.add(vendorUserId);

    for (const recipientId of recipients) {
      const isRenter = recipientId === dispute.userId;
      await db.notification
        .create({
          data: {
            userId: recipientId,
            type: "system",
            title:
              resolution === "approved"
                ? isRenter
                  ? "تم قبول نزاعك"
                  : "تم قبول نزاع ضد حجزك"
                : isRenter
                  ? "تم رفض نزاعك"
                  : "تم رفض نزاع ضد حجزك",
            message: `تم الفصل في النزاع${dispute.title ? ` «${dispute.title}»` : ""} — ${resolution === "approved" ? "مقبول" : "مرفوض"}.${note ? ` السبب: ${note}` : ""}`,
          },
        })
        .catch(() => {});
    }

    return NextResponse.json({
      dispute: {
        id,
        previousStatus,
        status: updated.status,
        resolution,
        // لا عمود resolvedAt في المخطط — updatedAt بعد الفصل هو الطابع الزمني
        resolvedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (e) {
    console.error("dispute resolve error:", e);
    return NextResponse.json(
      { error: "تعذّر الفصل في النزاع — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
