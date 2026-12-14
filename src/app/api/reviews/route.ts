import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { recomputeTrustScore } from "@/lib/trust-score";

/** إعادة حساب تقييم المنتج من التقييمات المعتمدة (إصلاح فجوة القديم). */
async function recalcProductRating(productId: string) {
  const agg = await db.review.aggregate({
    where: { productId, status: "approved" },
    _avg: { rating: true },
    _count: true,
  });
  const rating = agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : 0;
  await db.product
    .update({ where: { id: productId }, data: { rating } })
    .catch(() => {});
  return { rating, count: agg._count };
}

/**
 * GET /api/reviews?product_id= — التقييمات المعتمدة لمنتج (عام).
 * GET /api/reviews?status=pending — طابور إشراف التقييمات:
 *   • admin/staff: كل التقييمات بانتظار الاعتماد
 *   • بائع: تقييمات منتجاته فقط (جسر /admin/reviews + /reviews/moderation من القديم)
 */
export async function GET(req: NextRequest) {
  try {
    const productId = req.nextUrl.searchParams.get("product_id");
    const moderation = req.nextUrl.searchParams.get("status") === "pending";

    // ── طابور الإشراف (بائع/إدارة) ──
    if (moderation) {
      const user = await getSessionUser(req);
      if (!user) {
        return NextResponse.json({ error: "سجّل الدخول لعرض طابور الإشراف" }, { status: 401 });
      }
      const isAdmin = user.role === "admin" || user.role === "staff";
      if (isAdmin) {
        const pending = await db.review.findMany({
          where: { status: "pending" },
          orderBy: { createdAt: "asc" },
          take: 50,
          include: { product: { select: { id: true, nameAr: true, vendorId: true } } },
        });
        return NextResponse.json({ reviews: pending.map(shapePending) });
      }
      // بائع: منتجاته فقط
      const vendor = await db.vendor.findFirst({
        where: { userId: user.id },
        select: { id: true },
      });
      if (!vendor) {
        return NextResponse.json({ reviews: [] });
      }
      const pending = await db.review.findMany({
        where: { status: "pending", product: { vendorId: vendor.id } },
        orderBy: { createdAt: "asc" },
        take: 50,
        include: { product: { select: { id: true, nameAr: true, vendorId: true } } },
      });
      return NextResponse.json({ reviews: pending.map(shapePending) });
    }

    if (!productId) {
      return NextResponse.json({ error: "product_id مطلوب" }, { status: 400 });
    }
    const reviews = await db.review.findMany({
      where: { productId, status: "approved" },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return NextResponse.json({
      reviews: reviews.map((r) => ({
        id: r.id,
        reviewerName: r.reviewerName,
        rating: r.rating,
        comment: r.comment,
        isVerified: r.isVerified,
        createdAt: r.createdAt,
      })),
    });
  } catch (e) {
    console.error("reviews GET error:", e);
    return NextResponse.json({ error: "تعذّر تحميل التقييمات" }, { status: 500 });
  }
}

/** صياغة عنصر طابور الإشراف */
function shapePending(
  r: { id: string; reviewerName: string | null; rating: number; comment: string | null; createdAt: Date } & {
    product: { id: string; nameAr: string | null } | null;
  }
) {
  return {
    id: r.id,
    reviewerName: r.reviewerName,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.createdAt,
    productName: r.product?.nameAr ?? "منتج",
  };
}

/**
 * POST /api/reviews — تقييم بعد إيجار مكتمل (حرفي من القديم):
 * الحجز مكتمل + يخصّ المستخدم + تقييم واحد لكل حجز.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول لتقييم المنتج" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const bookingId = typeof body?.bookingId === "string" ? body.bookingId : "";
    const rating = Number(body?.rating ?? 0);
    const comment =
      typeof body?.comment === "string" ? body.comment.slice(0, 800) : null;

    if (!bookingId || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json(
        { error: "بيانات التقييم ناقصة — الحجز والتقييم (1-5) مطلوبان" },
        { status: 400 }
      );
    }

    const booking = await db.booking.findUnique({ where: { id: bookingId } });
    if (!booking || booking.userId !== user.id) {
      return NextResponse.json({ error: "الحجز غير موجود" }, { status: 404 });
    }
    if (booking.status !== "completed") {
      return NextResponse.json(
        { error: "لا يمكن التقييم إلا بعد إتمام الإيجار وتحرير الضمان" },
        { status: 400 }
      );
    }
    if (!booking.productId) {
      return NextResponse.json({ error: "الحجز بلا منتج مرتبط" }, { status: 400 });
    }

    const existing = await db.review.findFirst({ where: { bookingId } });
    if (existing) {
      return NextResponse.json(
        { error: "تم تقييم هذا الحجز مسبقاً" },
        { status: 409 }
      );
    }

    const review = await db.review.create({
      data: {
        userId: user.id,
        bookingId,
        productId: booking.productId,
        reviewerName:
          [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
          user.username ||
          "مستأجر موثّق",
        rating,
        comment,
        status: "pending",
        isVerified: user.isVerified,
      },
    });

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "system",
          title: "تم استلام تقييمك",
          message: "شكراً لك — تقييمك قيد المراجعة وسيظهر على صفحة المنتج بعد الاعتماد.",
        },
      })
      .catch(() => {});

    return NextResponse.json({
      review: { id: review.id, status: review.status, rating: review.rating },
    });
  } catch (e) {
    console.error("reviews POST error:", e);
    return NextResponse.json({ error: "تعذّر تسجيل التقييم" }, { status: 500 });
  }
}

/**
 * PATCH /api/reviews — اعتماد/رفض تقييم (admin أو بائع المنتج) + إعادة
 * حساب تقييم المنتج (سدّ فجوة القديم حيث لم يُعد الحساب أبداً).
 * الجسم: { reviewId, action: "approve" | "reject" }
 */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const reviewId = typeof body?.reviewId === "string" ? body.reviewId : "";
    const action = body?.action === "approve" ? "approve" : body?.action === "reject" ? "reject" : "";

    if (!reviewId || !action) {
      return NextResponse.json(
        { error: "reviewId و action (approve/reject) مطلوبان" },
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
    let allowed = user.role === "admin" || user.role === "staff";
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
      .catch(() => {});

    return NextResponse.json({ ok: true, status, productRating: ratingInfo });
  } catch (e) {
    console.error("reviews PATCH error:", e);
    return NextResponse.json({ error: "تعذّر تحديث التقييم" }, { status: 500 });
  }
}
