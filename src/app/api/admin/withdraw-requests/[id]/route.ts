import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { formatDZD } from "@/lib/dzd";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { checkAdminMutationRateLimit, getClientIp } from "@/lib/rate-limiter";
import { postMoneyEvent } from "@/lib/money/post-money-event";
import {
  WITHDRAW_TRANSITIONS,
  type WithdrawAction,
} from "@/lib/payouts";

// ═══════════════════════════════════════════════════════════════
// PATCH /api/admin/withdraw-requests/[id] — صمّام تنفيذ سحب المحفظة
// (Phase E/E2 — النمط المطبَّق من admin/payout-requests/[id]).
//
// آلة الحالات (نمط طلبات دفع البائعين حرفياً):
//   pending  → approved   (الإدارة أقرّت — الحوالة مجدولة)
//   pending  → paid       (حوالة اليوم نفسه — المرجع مطلوب)
//   approved → paid       (المسار الطبيعي — المرجع مطلوب)
//   pending/approved → rejected  (السبب مطلوب)
//   نهائية: paid / rejected — لا انتقالات بعدها.
//
// فرق جوهري عن طلبات البائعين: محفظة المستخدم خُصمت **عند الطلب**، لذا
// الرفض ليس «يبقى المبلغ في رصيدك» — هو ائتمان رجعي فعلي عبر
// postMoneyEvent داخل نفس معاملة الرفض (لا حالة rejected بلا ائتمان).
// التزامن: الانتقال updateMany محروس بحالة المصدر — مديران يتنافسان
// يُنتجان فائزاً واحداً بالضبط، والخاسر 409.
// ═══════════════════════════════════════════════════════════════

const WITHDRAW_ALREADY_SETTLED = "WITHDRAW_ALREADY_SETTLED";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireRole(req, "admin");
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const rateCheck = await checkAdminMutationRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "عمليات تعديل كثيرة — تباطأ قليلاً" },
        { status: 429 }
      );
    }

    const { id } = await params;
    const body = await req.json().catch(() => null);
    const action = body?.action as WithdrawAction | undefined;
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    const transferRef =
      typeof body?.transferRef === "string" ? body.transferRef.trim() : "";

    if (!action || !(action in WITHDRAW_TRANSITIONS)) {
      return NextResponse.json(
        { error: "إجراء غير صالح (approve | reject | mark_paid)" },
        { status: 400 }
      );
    }
    if (action === "reject" && note.length < 3) {
      return NextResponse.json({ error: "سبب الرفض مطلوب" }, { status: 400 });
    }
    if (action === "mark_paid" && transferRef.length < 3) {
      return NextResponse.json(
        { error: "مرجع الحوالة مطلوب لتوثيق الدفع" },
        { status: 400 }
      );
    }

    const request = await db.withdrawRequest.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, firstName: true } },
      },
    });
    if (!request) {
      return NextResponse.json({ error: "طلب السحب غير موجود" }, { status: 404 });
    }

    if (!WITHDRAW_TRANSITIONS[action].includes(request.status)) {
      return NextResponse.json(
        { error: `لا يمكن تنفيذ الإجراء: الطلب حالته «${request.status}»` },
        { status: 409 }
      );
    }

    const nextStatus =
      action === "approve" ? "approved" : action === "reject" ? "rejected" : "paid";

    let refundedBalance: number | null = null;

    if (action === "reject") {
      // الرفض = انتقال محروس + ائتمان رجعي في نفس المعاملة
      await db.$transaction(async (tx) => {
        const claimed = await tx.withdrawRequest.updateMany({
          where: { id, status: { in: [...WITHDRAW_TRANSITIONS.reject] } },
          data: {
            status: "rejected",
            adminNote: note,
            processedBy: user.id,
            processedAt: new Date(),
          },
        });
        if (claimed.count === 0) {
          throw new Error(WITHDRAW_ALREADY_SETTLED);
        }
        const { walletBalance } = await postMoneyEvent(tx, {
          userId: request.userId,
          direction: "credit",
          amount: Number(request.amount), // Number(): درع Phase L
          transactionType: "INCOME",
          referenceId: request.id,
          note: `إرجاع مبلغ سحب مرفوض (${formatDZD(Number(request.amount))}) إلى المحفظة — السبب: ${note}`,
        });
        refundedBalance = walletBalance;
      });
    } else {
      // approve / mark_paid — انتقال محروس فقط (المال خرج فعلاً بالحوالة اليدوية)
      const transition = await db.withdrawRequest.updateMany({
        where: { id, status: { in: [...WITHDRAW_TRANSITIONS[action]] } },
        data: {
          status: nextStatus,
          adminNote: note || request.adminNote,
          transferRef: action === "mark_paid" ? transferRef : request.transferRef,
          processedBy: user.id,
          processedAt: new Date(),
        },
      });
      if (transition.count === 0) {
        return NextResponse.json(
          { error: "تم تغيير حالة الطلب للتو بواسطة عملية أخرى" },
          { status: 409 }
        );
      }
    }

    // تدقيق مركزي — بنمط admin/payout-requests
    await db.activityLog
      .create({
        data: {
          userId: user.id,
          action: `admin_withdraw_${action}`,
          target: `withdraw_request:${id}`,
          ip: getClientIp(req),
        },
      })
      .catch(bestEffort("audit", "best-effort audit-log write failed"));

    // إشعار صاحب الطلب
    const amountLabel = formatDZD(Number(request.amount));
    let title = "";
    let message = "";
    if (action === "approve") {
      title = "تمت الموافقة على طلب السحب";
      message = `تمت الموافقة على سحب ${amountLabel}. ستتم الحوالة إلى حسابك (${request.accountNumber ? `…${request.accountNumber.slice(-4)}` : request.method}) وستصلك بيانات المرجع.`;
    } else if (action === "mark_paid") {
      title = `تم تحويل ${amountLabel}`;
      message = `تم تحويل ${amountLabel} إلى حسابك. مرجع الحوالة: ${transferRef} — احتفظ به للمراجعة.`;
    } else {
      title = "تم رفض طلب السحب — المبلغ رُتجع لمحفظتك";
      message = `تم رفض طلب سحب ${amountLabel}. السبب: ${note}. المبلغ (${amountLabel}) أُعيد إلى محفظتك ويمكنك إعادة الطلب بعد تصحيح بيانات الحساب.`;
    }
    await db.notification
      .create({
        data: {
          userId: request.userId,
          type: "financial",
          title,
          message,
        },
      })
      .catch(bestEffort("side-effect", "best-effort state update failed"));

    return NextResponse.json({
      withdrawRequest: {
        id,
        status: nextStatus,
        processedBy: user.id,
        processedAt: new Date().toISOString(),
        ...(action === "reject" ? { refundedBalance } : {}),
      },
    });
  } catch (e) {
    if (e instanceof Error && e.message === WITHDRAW_ALREADY_SETTLED) {
      return NextResponse.json(
        { error: "تم تغيير حالة الطلب للتو بواسطة عملية أخرى" },
        { status: 409 }
      );
    }
    logger.error("api/admin/withdraw-requests/[id]", "admin withdraw PATCH error:", {
      error: errorMessage(e),
    });
    return NextResponse.json(
      { error: "حدث خطأ أثناء معالجة طلب السحب" },
      { status: 500 }
    );
  }
}
