import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { isStaff } from "@/lib/roles";

// جلسة اختيارية (مسار عام) — خارج البوابة الإلزامية؛ بوابة الجلسة الإلزامية داخل فرع الإشراف فقط
/**
 * GET /api/reviews?productId= — التقييمات المعتمدة لمنتج (عام).
 * GET /api/reviews (بلا بارامترات) — تغذية الشريط الحيّ: آخر 8 تقييمات
 *   معتمدة بتعليق عبر المنصة كلها (عام — بديل بيانات DEMO الثابتة).
 * GET /api/reviews?status=pending — طابور إشراف التقييمات:
 *   • admin/staff: كل التقييمات بانتظار الاعتماد
 *   • بائع: تقييمات منتجاته فقط (جسر /admin/reviews + /reviews/moderation من القديم)
 */
export async function GET(req: NextRequest) {
  try {
    const productId = req.nextUrl.searchParams.get("productId");
    const moderation = req.nextUrl.searchParams.get("status") === "pending";

    // ── طابور الإشراف (بائع/إدارة) ──
    if (moderation) {
      const gate = await requireSession(req);
      if (!gate.ok) return gate.response;
      const user = gate.user;
      const staffViewer = isStaff(user.role);
      if (staffViewer) {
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

    // ── تغذية الشريط الحيّ (Phase K): بلا productId ولا طابور إشراف
    //    → آخر 8 تقييمات معتمدة بتعليق عبر المنصة (عام، بلا جلسة).
    //    اسم المنتج مضمّن لبطاقة «ماذا يقول مستأجرونا» الحيّة.
    if (!productId) {
      const feed = await db.review.findMany({
        where: { status: "approved", comment: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 8,
        include: { product: { select: { nameAr: true } } },
      });
      return NextResponse.json({
        reviews: feed.map((r) => ({
          id: r.id,
          reviewerName: r.reviewerName,
          rating: r.rating,
          comment: r.comment,
          isVerified: r.isVerified,
          createdAt: r.createdAt,
          productName: r.product?.nameAr ?? "منتج",
        })),
      });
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
    logger.error("api/reviews", "reviews GET error:", { error: errorMessage(e) });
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
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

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
      .catch(bestEffort("side-effect", "best-effort state update failed"));

    // 201 — التقييم سجلٌّ جديد قيد المراجعة
    return NextResponse.json(
      { review: { id: review.id, status: review.status, rating: review.rating } },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/reviews", "reviews POST error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر تسجيل التقييم" }, { status: 500 });
  }
}

