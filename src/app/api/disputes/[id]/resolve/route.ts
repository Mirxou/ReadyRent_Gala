import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { formatDZD } from "@/lib/dzd";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { STAFF_ROLES } from "@/lib/roles";
import { checkEscrowRateLimit } from "@/lib/rate-limiter";
import { findVendorUserId } from "@/lib/disputes";
import { releaseEscrowCore, refundEscrowAdminCore } from "@/lib/bookings/booking-core";
import {
  decideDisputeMoney,
  type DisputeResolution,
} from "@/lib/disputes-money";

// ═══════════════════════════════════════════════════════════════
// POST /api/disputes/[id]/resolve — الفصل في نزاع (إدارة فقط)
// منقول من donor مع تكييفات موثّقة، ثم Phase E/E3:
//   • enum القرار: approved | rejected — القرار يُسجَّل في رسالة نظام
//     + الحالة → resolved (لا عمود resolution في المخطط).
//   • الجسم { resolution, note? }.
//   • إشعار البائع إلى userId مالك سجل البائع وليس vendorId.
//   • حد عمليات الضمان checkEscrowRateLimit (10/دقيقة/مستخدم).
//
// E3 (Phase E) — ربط الفصل بالمال (البند 7 أصبح منفّذاً لا وعداً):
//   • approved (المستأجر كسب) → استرداد إداري كامل للضمان إلى محفظته
//     (refundEscrowAdminCore — استحواذ ذرّي + RefundRecord + قيد ESCROW_REFUNDED).
//   • rejected (المؤجر كسب) → تحرير الضمان الطبيعي: عمولة المنصة + دفعة
//     البائع + وديعة المستأجر (releaseEscrowCore — مادة 17).
//   • لا ضمان محتجز أو حالة غير مؤهلة → قرار مسجّل بلا حركة مال (skip).
//   • الترتيب الذرّي: الاستحواذ على النزاع أولاً (updateMany محروس)،
//     ثم الحركة المالية؛ فشلها الصلب يعيد فتح النزاع بحالته السابقة —
//     لا نزاع resolved بلا مالٍ تابع له (سباق قرارين متضادين مستحيل:
//     الخاسر في الاستحواذ يُخبَر 409 قبل أن يحرك أي دج).
// ═══════════════════════════════════════════════════════════════

const VALID_RESOLUTIONS = ["approved", "rejected"] as const;
const RESOLVABLE_STATUSES = ["filed", "under_review", "mediation", "appealed"];
const MAX_NOTE = 500;

/** POST — إدارة فقط (admin/staff) + حد الضمان. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  let previousStatus = "";
  try {
    const gate = await requireRole(req, ...STAFF_ROLES);
    if (!gate.ok) return gate.response;
    const user = gate.user;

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
      include: {
        booking: {
          select: { id: true, status: true, escrowStatus: true, productId: true },
        },
      },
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

    previousStatus = dispute.status;

    // ── E3: الاستحواذ على النزاع أولاً — قرار واحد فقط يفوز ──
    // من يحسم الاستحواذ يملك حق تحريك المال؛ الخاسر 409 نظيف بلا دج متحرك.
    const claim = await db.dispute.updateMany({
      where: { id, status: { in: RESOLVABLE_STATUSES } },
      data: { status: "resolved" },
    });
    if (claim.count === 0) {
      return NextResponse.json(
        { error: "تم الفصل في النزاع للتو بواسطة عملية أخرى" },
        { status: 409 }
      );
    }

    // ── القرار المالي الوحيد (lib/disputes-money) ──
    const moneyDecision = decideDisputeMoney(
      resolution as DisputeResolution,
      dispute.booking,
      dispute.title
    );

    // تنفيذ الحركة — فشل صلب يعيد فتح النزاع (لا resolved يتيمة بلا مال)
    let moneyOutcome: string = moneyDecision.reasonLabel;
    const moneyDetail: {
      action: string;
      refundAmount?: number;
      platformFee?: number;
      vendorNetAmount?: number;
    } = { action: moneyDecision.action };
    try {
      if (moneyDecision.action === "refund_full" && dispute.bookingId) {
        const outcome = await refundEscrowAdminCore(
          user.id,
          dispute.bookingId,
          moneyDecision.reasonLabel + (note ? ` — ${note}` : "")
        );
        if (outcome.ok) {
          moneyDetail.refundAmount = outcome.refundAmount;
          moneyOutcome = `${moneyDecision.reasonLabel} — أُعيد ${formatDZD(outcome.refundAmount)} إلى محفظة المستأجر`;
        } else if (outcome.status === 409) {
          // سباق مع تحرير/إلغاء/استرداد متزامن — الضمان سُوّي بالفعل، لا حركة جديدة
          moneyOutcome = `${moneyDecision.reasonLabel} — الضمان سُوّي للتو في عملية متزامنة، لا حركة مال جديدة`;
        } else {
          throw new Error(`refund core returned ${outcome.status}: ${outcome.error}`);
        }
      } else if (moneyDecision.action === "release" && dispute.bookingId) {
        const outcome = await releaseEscrowCore(user.id, dispute.bookingId);
        if (outcome.ok) {
          moneyDetail.platformFee = outcome.platformFee;
          moneyDetail.vendorNetAmount = outcome.vendorNetAmount;
          moneyOutcome = `${moneyDecision.reasonLabel} — عمولة المنصة ${formatDZD(outcome.platformFee)}، صافي المؤجر ${formatDZD(outcome.vendorNetAmount)}، وديعة المستأجر ${formatDZD(outcome.depositReturned)}`;
        } else if (outcome.status === 409) {
          moneyOutcome = `${moneyDecision.reasonLabel} — الضمان سُوّي للتو في عملية متزامنة، لا حركة مال جديدة`;
        } else {
          throw new Error(`release core returned ${outcome.status}: ${outcome.error}`);
        }
      }
      // skip: قرار مسجّل بلا حركة — moneyOutcome = reasonLabel كما هو
    } catch (moneyError) {
      // إعادة فتح النزاع — لا حالة resolved بلا مالٍ تابع لها
      await db.dispute
        .updateMany({
          where: { id, status: "resolved" },
          data: { status: previousStatus },
        })
        .catch((e) =>
          logger.error(
            "api/disputes/[id]/resolve",
            "reopen-after-money-failure failed for " + id,
            { error: errorMessage(e) }
          )
        );
      logger.warn(
        "api/disputes/[id]/resolve",
        "money action failed — dispute reopened to " + previousStatus,
        { error: errorMessage(moneyError) }
      );
      return NextResponse.json(
        { error: "تعذّرت الحركة المالية للفصل — أُعيد فتح النزاع، حاول لاحقاً" },
        { status: 500 }
      );
    }

    // رسالتا نظام (الحكم ثم تغيّر الحالة) + رسالة الحركة المالية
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
    await db.disputeMessage.create({
      data: {
        disputeId: id,
        type: "system",
        message: `الحركة المالية: ${moneyOutcome}`,
      },
    });

    // إشعار الطرفين: صاحب النزاع + البائع المالك لمنتج الحجز (بلا تكرار)
    const recipients = new Set<string>();
    if (dispute.userId) recipients.add(dispute.userId);
    const vendorUserId = await findVendorUserId(dispute.booking?.productId ?? null);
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
            message: `تم الفصل في النزاع${dispute.title ? ` «${dispute.title}»` : ""} — ${resolution === "approved" ? "مقبول" : "مرفوض"}.${note ? ` السبب: ${note}` : ""} ${moneyOutcome}`,
          },
        })
        .catch(bestEffort("side-effect", "best-effort state update failed"));
    }

    return NextResponse.json({
      dispute: {
        id,
        previousStatus,
        status: "resolved",
        resolution,
        resolvedAt: new Date().toISOString(),
      },
      money: moneyDetail,
    });
  } catch (e) {
    logger.error("api/disputes/[id]/resolve", "dispute resolve error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر الفصل في النزاع — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
