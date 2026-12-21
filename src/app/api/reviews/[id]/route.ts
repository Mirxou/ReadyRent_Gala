import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { isStaff } from "@/lib/roles";
import { recalcProductRating } from "@/lib/reviews";
import { recomputeTrustScore } from "@/lib/trust-score";

/**
 * PATCH /api/reviews/[id] — اعتماد/رفض تقييم واحد (admin أو بائع المنتج)
 * + إعادة حساب تقييم المنتج (سدّ فجوة القديم حيث لم يُعد الحساب أبداً).
 * القاعدة السكانية للعنونة (mixed_resource_addressing_styles): الطفرات
 * الموجَّهة لمورد واحد تضع المعرّف في المسار، وaction يبقى في الجسم.
 * الجسم: { action: "approve" | "reject" }
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const { id: reviewId } = await params;
    const body = await req.json().catch(() => null);
    const action =
      body?.action === "approve" ? "approve" : body?.action === "reject" ? "reject" : "";

    if (!reviewId || !action) {
      return NextResponse.json(
        { error: "action (approve/reject) مطلوب" },
        { status: 400 }
      );
    }

    const review = await db.review.findUnique({
      where: { id: reviewId },
      include: { product: { select: { id: true, vendorId: true } } },
    });
    if (!review) {
      return NextResponse.json({ error: "التقييم غير موجود" }, { status: 404 });
    }

    // admin/staff أو بائع المنتج
    let allowed = isStaff(user.role);
    if (!allowed && review.product?.vendorId) {
      const vendor = await db.vendor.findUnique({
        where: { id: review.product.vendorId },
        select: { userId: true },
      });
      allowed = vendor?.userId === user.id;
    }
    if (!allowed) {
      return NextResponse.json({ error: "غير مصرّح بمراجعة التقييم" }, { status: 403 });
    }

    const status = action === "approve" ? "approved" : "rejected";
    await db.review.update({ where: { id: review.id }, data: { status } });
    const ratingInfo = await recalcProductRating(review.productId);
    if (!ratingInfo.persisted) {
      return NextResponse.json(
        { error: "تم تحديث حالة التقييم لكن فشل تثبيت المتوسط على المنتج — أعد المحاولة" },
        { status: 500 }
      );
    }

    // اعتماد/رفض تقييم يغيّر متوسط المنتج — إعادة اشتقاق درجة مالك المتجر (S7)
    if (review.product?.vendorId) {
      const vendorOwner = await db.vendor.findUnique({
        where: { id: review.product.vendorId },
        select: { userId: true },
      });
      if (vendorOwner?.userId) {
        await recomputeTrustScore(vendorOwner.userId);
      }
    }

    await db.notification
      .create({
        data: {
          userId: review.userId,
          type: "system",
          title: status === "approved" ? "تم اعتماد تقييمك" : "تم رفض تقييمك",
          message:
            status === "approved"
              ? "ظهر تقييمك على صفحة المنتج — شكراً لمساهمتك في الثقة السيادية."
              : "لم يُعتمد تقييمك هذه المرة لعدم مطابقته معايير المجتمع.",
        },
      })
      .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));

    return NextResponse.json({ ok: true, status, productRating: ratingInfo });
  } catch (e) {
    logger.error("api/reviews/[id]", "reviews PATCH [id] route error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تحديث التقييم" }, { status: 500 });
  }
}
