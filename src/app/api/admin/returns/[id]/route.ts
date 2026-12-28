import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { isStaff, isVendor } from "@/lib/roles";
import { checkEscrowRateLimit } from "@/lib/rate-limiter";
import {
  canTransitionReturn,
  RETURN_STATUS_LABELS_AR,
  type ReturnStatus,
} from "@/lib/returns/state-machine";

// ═══════════════════════════════════════════════════════════════
// PATCH /api/admin/returns/[id] — قرار الفريق/البائع في طلب الإرجاع
// (Phase J/J2 — إدارة حصرية أو بائع صاحب منتج الحجز)
//
// من يُسمح له بالقرار (بوابة مُحكَمة صريحة):
//   • الطاقم (admin|staff) — على أي طلب.
//   • البائع (vendor) — فقط إذا كان منتج الحجز ملك متجره الحرفي
//     (booking.productId → vendor.userId === user.id)؛ غير ذلك 403.
//   • أي دور آخر (customer…) — 403 قبل قراءة أي شيء.
//
// الإجراءات (كل انتقال يُتحقق عبر canTransitionReturn قبل التنفيذ):
//   approve  : pending  → approved   (قبول الطلب)
//   reject   : pending  → rejected   (سبب مكتوب إلزامي — note)
//   complete : approved → completed  (إنهاء الإرجاع بعد استلام الأصل)
//
// لا مال هنا إطلاقاً — قرار الإرجاع حالة فقط؛ تحرير الضمان يبقى
// على مساره المالي الخاص (release-deposit) فلا ازدواج حركة.
//
// نمط الاستحواذ: updateMany محروس على الحالة المرّة — سباق قرارين
// متضادين مستحيل: الخاسر يُخبَر 409 قبل أن يحرك أي شيء (نمط H3).
// إشعار المستأجر عند كل تغيير حالة — best-effort خارج الاستحواذ.
// ═══════════════════════════════════════════════════════════════

const VALID_ACTIONS = ["approve", "reject", "complete"] as const;
const MAX_NOTE = 500;
const MIN_REJECT_NOTE = 3;

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const actor = gate.user;

    const { id } = await params;

    const body = await req.json().catch(() => null);
    const action = body?.action;
    if (
      typeof action !== "string" ||
      !(VALID_ACTIONS as readonly string[]).includes(action)
    ) {
      return NextResponse.json(
        { error: 'الإجراء يجب أن يكون "approve" أو "reject" أو "complete"' },
        { status: 400 }
      );
    }

    // سبب الرفض إلزامي — قرار بلا سبب مكتوب يُرفض قبل لمس القاعدة
    const note =
      typeof body?.note === "string" && body.note.trim()
        ? body.note.trim().slice(0, MAX_NOTE)
        : null;
    if (action === "reject" && (!note || note.length < MIN_REJECT_NOTE)) {
      return NextResponse.json(
        { error: "سبب الرفض مطلوب — اكتبه في خانة الملاحظة (3 أحرف على الأقل)" },
        { status: 400 }
      );
    }

    // ── قراءة المرّة: الطلب + الحجز + مالك المتجر (لبوابة الملكية) ──
    const returnReq = await db.returnRequest.findUnique({
      where: { id },
      include: {
        booking: {
          select: {
            id: true,
            productId: true,
            productName: true,
          },
        },
      },
    });
    if (!returnReq) {
      return NextResponse.json({ error: "طلب الإرجاع غير موجود" }, { status: 404 });
    }

    // بوابة القرار الصريحة: طاقم إداري، أو بائع صاحب منتج الحجز حرفياً
    if (!isStaff(actor.role)) {
      if (!isVendor(actor.role)) {
        return NextResponse.json(
          { error: "صلاحية غير كافية لهذا الإجراء" },
          { status: 403 }
        );
      }
      const product = returnReq.booking?.productId
        ? await db.product.findUnique({
            where: { id: returnReq.booking.productId },
            select: { vendorId: true },
          })
        : null;
      const vendor = product?.vendorId
        ? await db.vendor.findUnique({
            where: { id: product.vendorId },
            select: { userId: true },
          })
        : null;
      if (vendor?.userId !== actor.id) {
        return NextResponse.json(
          { error: "صلاحية غير كافية — طلب الإرجاع لا يخصّ متجرك" },
          { status: 403 }
        );
      }
    }

    // قرارات الطابور عمليات متكررة — حد الضمان نفسه لموجة القرارات
    const rateCheck = await checkEscrowRateLimit(actor.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "تجاوزت حد عمليات القرار — انتظر قليلاً ثم حاول مجدداً" },
        { status: 429 }
      );
    }

    const target: Record<(typeof VALID_ACTIONS)[number], string> = {
      approve: "approved",
      reject: "rejected",
      complete: "completed",
    };
    const to = target[action as (typeof VALID_ACTIONS)[number]];

    if (!canTransitionReturn(returnReq.status, to)) {
      return NextResponse.json(
        {
          error: `لا يمكن الانتقال من «${RETURN_STATUS_LABELS_AR[returnReq.status as ReturnStatus] ?? returnReq.status}» إلى «${RETURN_STATUS_LABELS_AR[to as ReturnStatus] ?? to}»`,
        },
        { status: 400 }
      );
    }

    // ── الاستحواذ CAS: تحديث واحد محروس على الحالة المرّة (ذري بذاته) ──
    const cas = await db.returnRequest.updateMany({
      where: { id, status: returnReq.status },
      data: {
        status: to,
        ...(note ? { note } : {}),
      },
    });
    if (cas.count === 0) {
      // سباق قرار متزامن — الخاسر 409 قبل أي تغيير
      return NextResponse.json(
        { error: "تم اتخاذ قرار بشأن هذا الطلب للتو بواسطة عملية أخرى" },
        { status: 409 }
      );
    }

    // ── إشعار المستأجر عند كل تغيير حالة — best-effort بعد الاستحواذ ──
    // (طلبات بلا مستأجر مرتبط — userId فارغ — لا تُشعَر، ولا يمنع ذلك القرار)
    if (returnReq.userId) {
      const noticeByAction: Record<(typeof VALID_ACTIONS)[number], string> = {
        approve: "تم قبول طلب إرجاعك — جهّز المنتج وفق تعليمات الفريق",
        reject: `تم رفض طلب إرجاعك${note ? ` — السبب: ${note}` : ""}`,
        complete: "تم إكمال إجراء الإرجاع وإغلاق الطلب",
      };
      await db.notification
        .create({
          data: {
            userId: returnReq.userId,
            type: "system",
            title: "تحديث على طلب الإرجاع",
            message: `${noticeByAction[action as (typeof VALID_ACTIONS)[number]]} — حجز «${returnReq.booking?.productName ?? "منتج"}».`,
          },
        })
        .catch(bestEffort("side-effect", "best-effort state update failed"));
    }

    return NextResponse.json({
      returnRequest: {
        id,
        previousStatus: returnReq.status,
        status: to,
        statusAr: RETURN_STATUS_LABELS_AR[to as ReturnStatus] ?? to,
        note,
      },
    });
  } catch (e) {
    logger.error("api/admin/returns/[id]", "return decision error:", {
      error: errorMessage(e),
    });
    return NextResponse.json(
      { error: "تعذّر تنفيذ القرار — لم يتغير شيء، حاول لاحقاً" },
      { status: 500 }
    );
  }
}
