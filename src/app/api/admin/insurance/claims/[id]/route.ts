import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { formatDZD } from "@/lib/dzd";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { checkEscrowRateLimit } from "@/lib/rate-limiter";
import { postMoneyEvent } from "@/lib/money/post-money-event";
import { CLAIM_REASON_LABELS_AR, CLAIM_STATUS_LABELS_AR, computeClaimCap, isPositiveIntegerAmount, canTransitionClaim, type ClaimReason } from "@/lib/insurance/claims";

// ═══════════════════════════════════════════════════════════════
// PATCH /api/admin/insurance/claims/[id] — قرار الإدارة في المطالبة
// (Phase H/H3 — إدارة حصرية admin)
//
// الإجراءات (كل انتقال يُتحقق عبر canTransitionClaim قبل التنفيذ):
//   review  : submitted    → under_review   (حالة فقط — بلا مال)
//   approve : under_review → approved       (تثبيت approvedAmount ≤ سقف
//             التغطية المثبت — بلا مال؛ المبلغ الافتراضي = المطلوب)
//   reject  : submitted|under_review → rejected (تحرر بوابة CAS للحجز)
//   pay     : approved     → paid           (الحركة المالية الوحيدة:
//             credit للمحفظة عبر postMoneyEvent + قيد إيراد سالب على
//             PlatformRevenue + تسجيل referenceTransactionId — كلها
//             داخل نفس المعاملة مع الاستحواذ CAS؛ فشل أي خطوة يتراجع
//             بالحالة والمال معاً فلا مطالبة paid يتيمة بلا دفتر).
//
// نمط الاستحواذ: updateMany محروس على الحالة المرّة — سباق قرارين
// متضادين مستحيل: الخاسر يُخبَر 409 قبل أن يحرك أي دج.
// ═══════════════════════════════════════════════════════════════

const VALID_ACTIONS = ["review", "approve", "reject", "pay"] as const;
const MAX_NOTE = 500;
const CLAIM_CONFLICT = "INSURANCE_CLAIM_CONFLICT";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireRole(req, "admin");
    if (!gate.ok) return gate.response;
    const admin = gate.user;

    // قرارات المطالبات عمليات حساسة على الأموال — حد الضمان نفسه
    const rateCheck = await checkEscrowRateLimit(admin.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "تجاوزت حد عمليات القرار — انتظر قليلاً ثم حاول مجدداً" },
        { status: 429 }
      );
    }

    const { id } = await params;

    const body = await req.json().catch(() => null);
    const action = body?.action;
    if (
      typeof action !== "string" ||
      !(VALID_ACTIONS as readonly string[]).includes(action)
    ) {
      return NextResponse.json(
        { error: 'الإجراء يجب أن يكون "review" أو "approve" أو "reject" أو "pay"' },
        { status: 400 }
      );
    }
    const note =
      typeof body?.note === "string" && body.note.trim()
        ? body.note.trim().slice(0, MAX_NOTE)
        : null;

    // ── قراءة المرّة: المطالبة + الحجز + الخطة (لسقف التغطية) ──
    const claim = await db.insuranceClaim.findUnique({
      where: { id },
      include: {
        booking: {
          select: { id: true, totalPrice: true, productName: true },
        },
        plan: { select: { id: true, price: true, nameAr: true } },
      },
    });
    if (!claim) {
      return NextResponse.json(
        { error: "المطالبة غير موجودة" },
        { status: 404 }
      );
    }

    const target: Record<(typeof VALID_ACTIONS)[number], string> = {
      review: "under_review",
      approve: "approved",
      reject: "rejected",
      pay: "paid",
    };
    const to = target[action as (typeof VALID_ACTIONS)[number]];

    if (!canTransitionClaim(claim.status, to)) {
      return NextResponse.json(
        {
          error: `لا يمكن الانتقال من «${CLAIM_STATUS_LABELS_AR[claim.status as keyof typeof CLAIM_STATUS_LABELS_AR] ?? claim.status}» إلى «${CLAIM_STATUS_LABELS_AR[to as keyof typeof CLAIM_STATUS_LABELS_AR] ?? to}»`,
        },
        { status: 400 }
      );
    }

    // ── التحقق من المبلغ المعتمد (approve فقط) ضد السقف المثبت ──
    let approvedAmount: number | null = null;
    if (action === "approve") {
      const requested = body?.approvedAmount ?? claim.claimedAmount;
      if (!isPositiveIntegerAmount(requested)) {
        return NextResponse.json(
          { error: "المبلغ المعتمد يجب أن يكون دجراً صحيحاً موجباً" },
          { status: 400 }
        );
      }
      const cap = computeClaimCap(
        claim.claimedAmount,
        claim.plan ? Number(claim.plan.price) : null, // Number(): درع Phase L (bigint على PG)
        Number(claim.booking?.totalPrice ?? 0)
      );
      if (requested > cap) {
        return NextResponse.json(
          {
            error: `المبلغ المعتمد يتجاوز سقف التغطية المثبت — الحد الأقصى ${cap}`,
            claimCap: cap,
          },
          { status: 400 }
        );
      }
      approvedAmount = requested;
    }

    const reasonAr =
      CLAIM_REASON_LABELS_AR[claim.reason as ClaimReason] ?? claim.reason;

    // ── المعاملة الواحدة: CAS + الحركة المالية (كلاهما أو لا شيء) ──
    const result = await db.$transaction(async (tx) => {
      const cas = await tx.insuranceClaim.updateMany({
        where: { id, status: claim.status },
        data: {
          status: to,
          ...(action === "approve" ? { approvedAmount } : {}),
          ...(note ? { adminNote: note } : {}),
          ...(action === "approve" || action === "reject" || action === "pay"
            ? { decidedById: admin.id, decidedAt: new Date() }
            : {}),
        },
      });
      if (cas.count === 0) {
        // سباق قرار متزامن — الخاسر 409 قبل أي دج
        throw new Error(CLAIM_CONFLICT);
      }

      // pay: الحركة الوحيدة — credit للمحفظة + دفتر الإيراد السالب
      if (action === "pay") {
        const amount = claim.approvedAmount;
        if (!isPositiveIntegerAmount(amount)) {
          // مطالبة approved بلا مبلغ مثبت — حالة غير قانونية؛ المعاملة
          // تتراجع كاملة والمطالبة تبقى approved كما كانت
          throw new Error("CLAIM_PAY_WITHOUT_APPROVED_AMOUNT");
        }

        const money = await postMoneyEvent(tx, {
          userId: claim.userId,
          direction: "credit",
          amount,
          transactionType: "INCOME",
          referenceId: claim.id,
          note: `تعويض مطالبة تأمين (${reasonAr}) — حجز ${claim.bookingId.slice(-6)}`,
        });

        // truth & loss: إيراد المنصة يُخفَض بالتعويض داخل نفس المعاملة
        await tx.platformRevenue.create({
          data: {
            source: "insurance_claim_payout",
            amount: -amount,
            bookingId: claim.bookingId,
            note: `تعويض مطالبة تأمين (${reasonAr}) — خسارة منصة`,
          },
        });

        // سند القيد الدفتري على المطالبة — الإثبات الدفتري الكامل
        await tx.insuranceClaim.update({
          where: { id },
          data: { referenceTransactionId: money.transactionId },
        });

        // paid حالة نهائية — بوابة المطالبة على الحجز تُحرَّر
        await tx.booking.updateMany({
          where: { id: claim.bookingId, hasOpenClaim: true },
          data: { hasOpenClaim: false },
        });

        return { money };
      }

      // reject: حالة نهائية — تحرير بوابة الحجز (سمح بإعادة التقديم)
      if (action === "reject") {
        await tx.booking.updateMany({
          where: { id: claim.bookingId, hasOpenClaim: true },
          data: { hasOpenClaim: false },
        });
      }

      return { money: null };
    });

    // ── إشعار best-effort خارج المعاملة (سياسة الإشعارات المالية) ──
    const noticeByAction: Record<(typeof VALID_ACTIONS)[number], string> = {
      review: "مطالبتك انتقلت إلى مرحلة المراجعة",
      approve: `تم اعتماد مطالبتك بمبلغ ${formatDZD(approvedAmount ?? 0)} — بانتظار الصرف`,
      reject: `تم رفض مطالبتك${note ? ` — السبب: ${note}` : ""}`,
      pay: `تم صرف تعويض مطالبتك ${formatDZD(Number(claim.approvedAmount) ?? 0)} إلى محفظتك`,
    };
    await db.notification
      .create({
        data: {
          userId: claim.userId,
          type: "financial",
          title: "تحديث على مطالبة التأمين",
          message: `${noticeByAction[action as (typeof VALID_ACTIONS)[number]]} — حجز #${claim.bookingId.slice(-6)}.`,
        },
      })
      .catch(bestEffort("side-effect", "best-effort state update failed"));

    return NextResponse.json({
      claim: {
        id,
        previousStatus: claim.status,
        status: to,
        statusAr: CLAIM_STATUS_LABELS_AR[to as keyof typeof CLAIM_STATUS_LABELS_AR] ?? to,
        approvedAmount: action === "approve" ? approvedAmount : claim.approvedAmount,
      },
      money: result.money
        ? {
            credited: claim.approvedAmount ?? 0,
            walletBalance: result.money.walletBalance,
            transactionId: result.money.transactionId,
          }
        : null,
    });
  } catch (e) {
    if (e instanceof Error && e.message === CLAIM_CONFLICT) {
      return NextResponse.json(
        { error: "تم اتخاذ قرار بشأن هذه المطالبة للتو بواسطة عملية أخرى" },
        { status: 409 }
      );
    }
    logger.error("api/admin/insurance/claims/[id]", "claim decision error:", {
      error: errorMessage(e),
    });
    return NextResponse.json(
      { error: "تعذّر تنفيذ القرار — لم يتغير شيء، حاول لاحقاً" },
      { status: 500 }
    );
  }
}
