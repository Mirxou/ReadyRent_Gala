import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { formatDZD } from "@/lib/payments/dzd";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { checkAdminMutationRateLimit, getClientIp } from "@/lib/rate-limiter";

/**
 * PATCH /api/admin/payout-requests/[id] — صمّام خروج النقود من جهة الإدارة
 * (منقول من النسخة القديمة مع انحراف موثّق).
 *
 * آلة الحالات (انضباط المال — حرفياً من المانح):
 *   pending  → approved   (المدير أقرّ — الحوالة مجدولة)
 *   pending  → paid       (حوالة اليوم نفسه — مسموحة، المرجع مطلوب)
 *   approved → paid       (المسار الطبيعي — المرجع مطلوب)
 *   pending/approved → rejected  (السبب مطلوب)
 *   نهائية: paid / rejected — لا انتقالات بعدها.
 *
 * التزامن: الانتقال updateMany محروس بحالة المصدر المتوقعة — مديران
 * يتنافسان على نفس الطلب يُنتج فائزاً واحداً بالضبط؛ الخاسر يُخبَر 409
 * لا حالة مزدوجة.
 *
 * انحراف موثّق عن المانح: كان يرسل بريداً عبر email-outbox؛ لا بنية بريد
 * في التطبيق النشط — استُبدل بـ db.notification (إشعار داخلي عربي).
 * المانح لا يعدّل المحفظة ولا ينشئ PayoutRecord عند الدفع — الفعل الوحيد
 * هو تحديث PayoutRequest نفسها — لذا لم تُخترع أي آثار جانبية مالية.
 */

type Action = "approve" | "reject" | "mark_paid";

const ALLOWED_TRANSITIONS: Record<Action, string[]> = {
  approve: ["pending"],
  reject: ["pending", "approved"],
  mark_paid: ["pending", "approved"],
};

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
    const action = body?.action as Action | undefined;
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    const transferRef =
      typeof body?.transferRef === "string" ? body.transferRef.trim() : "";

    if (!action || !(action in ALLOWED_TRANSITIONS)) {
      return NextResponse.json(
        { error: "إجراء غير صالح (approve | reject | mark_paid)" },
        { status: 400 }
      );
    }
    if (action === "reject" && note.length < 3) {
      return NextResponse.json(
        { error: "سبب الرفض مطلوب" },
        { status: 400 }
      );
    }
    if (action === "mark_paid" && transferRef.length < 3) {
      return NextResponse.json(
        { error: "مرجع الحوالة مطلوب لتوثيق الدفع" },
        { status: 400 }
      );
    }

    const payoutRequest = await db.payoutRequest.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, firstName: true } },
      },
    });
    if (!payoutRequest) {
      return NextResponse.json(
        { error: "طلب السحب غير موجود" },
        { status: 404 }
      );
    }

    if (!ALLOWED_TRANSITIONS[action].includes(payoutRequest.status)) {
      return NextResponse.json(
        {
          error: `لا يمكن تنفيذ الإجراء: الطلب حالته «${payoutRequest.status}»`,
        },
        { status: 409 }
      );
    }

    const nextStatus =
      action === "approve" ? "approved" : action === "reject" ? "rejected" : "paid";

    // ── انتقال محروس: لا يفوز إلا إذا بقيت الحالة كما رأيناها ──
    const transition = await db.payoutRequest.updateMany({
      where: { id, status: { in: ALLOWED_TRANSITIONS[action] } },
      data: {
        status: nextStatus,
        adminNote: note || payoutRequest.adminNote,
        transferRef: action === "mark_paid" ? transferRef : payoutRequest.transferRef,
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

    // تدقيق مركزي: قرار الإدارة على طلب السحب (بنمط admin/users)
    await db.activityLog
      .create({
        data: {
          userId: user.id,
          action: `admin_payout_${action}`,
          target: `payout_request:${id}`,
          ip: getClientIp(req),
        },
      })
      .catch((e) => logger.error("audit", "best-effort audit-log write failed", { error: e instanceof Error ? e.message : String(e) }));

    // ── إشعار صاحب الطلب (بدل بريد المانح — انحراف موثّق أعلاه) ──
    const amountLabel = formatDZD(payoutRequest.amount);
    let title = "";
    let message = "";
    if (action === "approve") {
      title = "تمت الموافقة على طلب السحب";
      message = `تمت الموافقة على طلب سحب ${amountLabel}. سيتم تنفيذ الحوالة قريباً وستصلك بياناتها.`;
    } else if (action === "mark_paid") {
      title = `تم تحويل ${amountLabel}`;
      message = `تم تحويل ${amountLabel} من أرباحك. مرجع الحوالة: ${transferRef} — احتفظ به للمراجعة.`;
    } else {
      title = "تم رفض طلب السحب";
      message = `تم رفض طلب سحب ${amountLabel}. السبب: ${note}. المبلغ يبقى في رصيدك المتاح ويمكنك إعادة المحاولة بعد تصحيح بيانات الحساب.`;
    }
    await db.notification
      .create({
        data: {
          userId: payoutRequest.userId,
          type: "financial",
          title,
          message,
        },
      })
      .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));

    return NextResponse.json({
      payoutRequest: {
        id,
        status: nextStatus,
        processedBy: user.id,
        processedAt: new Date().toISOString(),
      },
    });
  } catch (e) {
    logger.error("api/admin/payout-requests/[id]", "admin payout-request PATCH error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء معالجة طلب السحب" },
      { status: 500 }
    );
  }
}
