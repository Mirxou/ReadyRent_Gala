import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { checkAdminMutationRateLimit, getClientIp } from "@/lib/rate-limiter";

// ═══════════════════════════════════════════════════════════════
// POST /api/admin/kyb/[id]/decision — صمّام قرار توثيق الكيان
// (15-KYC-KYB-ACTIVATION).
//
// المدير (admin فقط) يقرر في طلب KYB قيد الانتظار:
//   approve → Vendor.isVerified=true + kybStatus=verified + إشعار البائع
//   reject  → سبب إلزامي + kybStatus=rejected + إشعار — إعادة التقديم متاحة
//
// التزامن: الانتقال updateMany محروس بحالة المصدر (pending) —
// مديران يتنافسان يُنتج فائزًا واحدًا؛ الخاسر 409. الحالات
// النهائية (verified/rejected/ai_rejected) لا تُعاد المساسة.
// ═══════════════════════════════════════════════════════════════

export async function POST(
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
    const action = body?.action;
    const note =
      typeof body?.note === "string" ? body.note.trim().slice(0, 500) : "";

    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        { error: "القرار يجب أن يكون approve أو reject" },
        { status: 400 }
      );
    }
    if (action === "reject" && !note) {
      return NextResponse.json(
        { error: "سبب الرفض إلزامي — البائع يحتاجه لإعادة التقديم الواعية" },
        { status: 400 }
      );
    }

    // الطلب المرجو إقراره موجود وقيد الانتظار
    const submission = await db.kybVerification.findUnique({
      where: { id },
      select: { id: true, vendorId: true, userId: true, status: true },
    });
    if (!submission) {
      return NextResponse.json(
        { error: "طلب التوثيق غير موجود" },
        { status: 404 }
      );
    }
    if (submission.status !== "pending") {
      return NextResponse.json(
        {
          error:
            "القرار سبق أن صدر في هذا الطلب (حالة نهائية أو سابقة) — لا يُعاد",
        },
        { status: 409 }
      );
    }

    // ── الانتقال المحروس بالحالة: pending → verified/rejected ──
    const nextStatus = action === "approve" ? "verified" : "rejected";
    const updatedCount = await db.kybVerification.updateMany({
      where: { id, status: "pending" },
      data: {
        status: nextStatus,
        decisionNote: action === "approve" ? note || null : note,
        decidedBy: user.id,
        decidedAt: new Date(),
      },
    });
    if (updatedCount.count === 0) {
      return NextResponse.json(
        { error: "تعارض: القرار صدر من مراجع آخر للتو" },
        { status: 409 }
      );
    }

    // تدقيق مركزي: قرار الإدارة على توثيق الكيان (بنمط admin/users)
    await db.activityLog
      .create({
        data: {
          userId: user.id,
          action: `admin_kyb_${action}`,
          target: `kyb_submission:${id}`,
          ip: getClientIp(req),
        },
      })
      .catch((e) => logger.error("audit", "best-effort audit-log write failed", { error: e instanceof Error ? e.message : String(e) }));

    // ── الأثر الجانبي على المتجر (قبول فقط) ──
    if (action === "approve") {
      await db.vendor
        .update({
          where: { id: submission.vendorId },
          data: { isVerified: true, kybStatus: "verified" },
        })
        .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));
    } else {
      await db.vendor
        .update({
          where: { id: submission.vendorId },
          data: { kybStatus: "rejected" },
        })
        .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));
    }

    await db.notification
      .create({
        data: {
          userId: submission.userId,
          type: "trust",
          title:
            action === "approve"
              ? "تم توثيق كيانك التجاري"
              : "طلب توثيق الكيان مرفوض",
          message:
            action === "approve"
              ? "متجر موثّق الآن (RC/NIF) — بوابة السحب مفعّلة وثقة العملاء ترفع بحد ذاتها."
              : `سبب الرفض: ${note} — يمكنك معالجة الملاحظة وإعادة التقديم من لوحة البائع.`,
        },
      })
      .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));

    return NextResponse.json({
      submission: { id, status: nextStatus },
      vendor: { id: submission.vendorId, kybStatus: action === "approve" ? "verified" : "rejected" },
    });
  } catch (e) {
    logger.error("api/admin/kyb/[id]/decision", "admin/kyb decision error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تسجيل قرار التوثيق — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
