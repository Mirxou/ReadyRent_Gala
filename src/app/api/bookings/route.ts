import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { computeDepositHeld, computeRefundPolicy } from "@/lib/payments/escrow";
import { createBookingCore } from "@/lib/bookings/booking-create";
import { checkCreateRateLimit, getClientIp } from "@/lib/rate-limiter";

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    const bookings = await db.booking.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        product: { select: { id: true, nameAr: true, rating: true, vendorId: true, depositAmount: true } },
        contracts: { select: { id: true, status: true, signedAt: true } },
      },
    });

    const payments = await db.payment.findMany({
      where: { bookingId: { in: bookings.map((b) => b.id) } },
      orderBy: { createdAt: "desc" },
    });
    const paymentByBooking = new Map<string, (typeof payments)[number]>();
    for (const p of payments) {
      if (p.bookingId && !paymentByBooking.has(p.bookingId)) {
        paymentByBooking.set(p.bookingId, p);
      }
    }

    const myReviews = await db.review.findMany({
      where: { userId: user.id, bookingId: { in: bookings.map((b) => b.id) } },
      select: { bookingId: true, status: true },
    });
    const reviewedBookings = new Set(myReviews.map((r) => r.bookingId));

    return NextResponse.json({
      bookings: bookings.map((b) => {
        const payment = paymentByBooking.get(b.id) ?? null;
        const policy = computeRefundPolicy(b.startDate, b.totalPrice);
        const contract = b.contracts[0] ?? null;
        return {
          id: b.id,
          productName: b.productName,
          productImage: b.productImage,
          startDate: b.startDate,
          endDate: b.endDate,
          totalPrice: b.totalPrice,
          status: b.status,
          escrowStatus: b.escrowStatus,
          quantity: b.quantity,
          size: b.size,
          color: b.color,
          notes: b.notes,
          hasInsurance: b.hasInsurance,
          extraServices: safeParseExtra(b.extraServices),
          createdAt: b.createdAt,
          // الكراء المتكرر (درس PayRent)
          recurrence: b.recurrence,
          renewalsLeft: b.renewalsLeft,
          cyclePrice: b.cyclePrice,
          autoRenew: b.autoRenew,
          parentBookingId: b.parentBookingId,
          // هل توجد دورة تالية في السلسلة (تجديد سبق إنشاؤه)
          hasRenewalChild: bookings.some((x) => x.parentBookingId === b.id),
          // معلومات الدفع والوديعة (مأخوذة من الدفعة الفعلية — وإن لم تُسدد بعد
          // فمعاينة وديعة المنتج بنفس معادلة السداد حتى لا يفاجئ المستخدم بالمبلغ)
          paidAmount: payment?.amount ?? 0,
          depositAmount: payment
            ? Math.max(0, payment.amount - b.totalPrice)
            : computeDepositHeld(b.product?.depositAmount, b.totalPrice),
          paymentStatus: payment?.status ?? null,
          paymentMethod: payment?.method ?? null,
          // العقد
          contract: contract
            ? { id: contract.id, status: contract.status, signedAt: contract.signedAt }
            : null,
          // معاينة سياسة الإلغاء (حساب خادمي — لا ثقة بالعميل)
          canCancel:
            ["pending", "confirmed", "active"].includes(b.status) && policy.canCancel,
          refundPercent: policy.refundPercent,
          // هل قيّم المستخدم هذا الحجز؟
          hasReviewed: reviewedBookings.has(b.id),
        };
      }),
    });
  } catch (e) {
    logger.error("api/api/bookings", "bookings GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تحميل الحجوزات" }, { status: 500 });
  }
}

function safeParseExtra(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * إنشاء حجز — عبر النواة الموحّدة (booking-create): منطق القديم الكامل
 * (حد الاشتراك، التأمين، الكمية، الخدمات الإضافية، عقد تلقائي) + إشعار الجديد.
 * السداد خطوة منفصلة (pay) تحاكي جلسة Chargily: confirmed + held + عقد.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "سجّل الدخول أولاً لإتمام الحجز" },
        { status: 401 }
      );
    }

    // درع المعدّل (من القديم): 20 عملية إنشاء/دقيقة لكل IP
    const rl = await checkCreateRateLimit(getClientIp(req));
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة جداً — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);

    const result = await createBookingCore({
      userId: user.id,
      productId: typeof body?.productId === "string" ? body.productId : "",
      startDate: typeof body?.startDate === "string" ? body.startDate : "",
      endDate: typeof body?.endDate === "string" ? body.endDate : "",
      quantity: Number.isInteger(body?.quantity) ? body.quantity : 1,
      size: typeof body?.size === "string" && body.size ? body.size : null,
      color: typeof body?.color === "string" && body.color ? body.color : null,
      notes: typeof body?.notes === "string" ? body.notes.slice(0, 500) : null,
      hasInsurance: body?.hasInsurance === true,
      insurancePlanId:
        typeof body?.insurancePlanId === "string" && body.insurancePlanId
          ? body.insurancePlanId
          : null,
      extraServices: Array.isArray(body?.extraServices)
        ? body.extraServices.filter(
            (s: unknown): s is string => typeof s === "string" && s.length > 0
          )
        : [],
      // خيار «من يدفع رسوم الخدمة» (درس RentSpree) — vendor/renter/split
      feePayer:
        body?.feePayer === "renter" || body?.feePayer === "split"
          ? body.feePayer
          : "vendor",
      // الكراء المتكرر (درس PayRent) — none/weekly/monthly
      recurrence:
        body?.recurrence === "weekly" || body?.recurrence === "monthly"
          ? body.recurrence
          : "none",
      cycles: Number.isInteger(body?.cycles) ? body.cycles : 1,
      autoRenew: body?.autoRenew === true,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, code: result.code ?? undefined },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        booking: result.booking,
        quote: result.quote,
        nextStep: "pay",
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/api/bookings", "booking POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر إنشاء الحجز — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
