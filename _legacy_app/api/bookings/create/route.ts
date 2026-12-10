import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionFromRequest, authRequiredResponse } from '@/lib/auth-server';
import { createBookingSchema, validateBody } from '@/lib/validators';
import { logger } from '@/lib/logger';
import { checkCreateRateLimit, getClientIp } from '@/lib/rate-limiter';

// ═══════════════════════════════════════════════════════════════
// POST /api/bookings/create — Create a new booking
// ═══════════════════════════════════════════════════════════════
export async function POST(request: Request) {
  try {
    // ── Rate limiting ──
    const clientIp = getClientIp(request);
    const rateCheck = await checkCreateRateLimit(clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_ar: 'محاولات كثيرة. حاول بعد قليل.', message_en: 'Too many requests. Please try again later.', code: 'RATE_LIMITED' },
        { status: 429 }
      );
    }

    const session = await getSessionFromRequest(request);
    if (!session) return authRequiredResponse();

    const body = await request.json();

    // ── Zod validation ──
    const vResult = validateBody(createBookingSchema, body);
    if (!vResult.success) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_ar: vResult.message, message_en: vResult.message, code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const { product_id, start_date, end_date, quantity } = vResult.data;
    const startDate = new Date(start_date);
    const endDate = new Date(end_date);

    // ── Subscription bookings limit (revenue protection) ──
    // Free tier without active subscription: 3 bookings / rolling 30 days.
    // Active subscription: plan's bookingsLimit counted since subscription start.
    const activeSub = await db.userSubscription.findFirst({
      where: { userId: session.userId, status: 'active' },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    const subIsActive = !!activeSub && (!activeSub.endDate || activeSub.endDate > now);

    let planLimit: number;
    let periodStart: Date;
    let planName: string;

    if (subIsActive && activeSub) {
      planLimit = activeSub.plan.bookingsLimit; // -1 = unlimited
      periodStart = activeSub.startDate;
      planName = activeSub.plan.nameAr || activeSub.plan.planId;
    } else {
      // Free tier — read the free plan limit from DB if seeded, else default 3
      const freePlan = await db.subscriptionPlan.findUnique({
        where: { planId: 'free' },
        select: { bookingsLimit: true },
      });
      planLimit = freePlan?.bookingsLimit ?? 3;
      periodStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      planName = 'المجانية';
    }

    if (planLimit !== -1) {
      const bookingsUsed = await db.booking.count({
        where: { userId: session.userId, createdAt: { gte: periodStart } },
      });

      if (bookingsUsed >= planLimit) {
        return NextResponse.json(
          {
            success: false,
            dignity_preserved: true,
            message_ar: `وصلت لحد حجوزات خطة «${planName}» (${planLimit} حجزاً). للرفع من الحد، انتقل إلى /subscriptions`,
            message_en: `You reached the booking limit of the "${planName}" plan (${planLimit}). Upgrade at /subscriptions`,
            code: 'SUBSCRIPTION_LIMIT',
          },
          { status: 403 }
        );
      }
    }

    const product = await db.product.findUnique({
      where: { id: product_id },
      select: { name: true, nameAr: true, primaryImage: true, isAvailable: true, pricePerDay: true, vendorId: true },
    });

    if (!product) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_en: 'Product not found', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    if (!product.isAvailable) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_en: 'Product is not available for booking', code: 'PRODUCT_UNAVAILABLE' },
        { status: 400 }
      );
    }

    // ── Double-booking check ──
    const conflictingBookings = await db.booking.count({
      where: {
        productId: product_id,
        status: { in: ['pending', 'confirmed', 'active'] },
        startDate: { lt: end_date },
        endDate: { gt: start_date },
      },
    });

    if (conflictingBookings > 0) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_en: 'Product is already booked for the selected dates', code: 'DATE_CONFLICT' },
        { status: 409 }
      );
    }

    // ── Server-side price calculation (ignore client-supplied total_price) ──
    if (product.pricePerDay == null || product.pricePerDay < 0) {
      return NextResponse.json(
        { success: false, dignity_preserved: true, message_en: 'Product has invalid pricing', code: 'INVALID_PRICE' },
        { status: 400 }
      );
    }

    const numberOfDays = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
    let calculatedTotalPrice = product.pricePerDay * numberOfDays * quantity;

    // ── Insurance plan selection ──
    // Explicit plan_id → validate it's active and use its price.
    // No plan_id → default to the CHEAPEST active plan (was: most expensive — fixed).
    let insuranceFee = 0;
    if (vResult.data.has_insurance) {
      let insurancePlan = null;

      if (vResult.data.insurance_plan_id) {
        insurancePlan = await db.insurancePlan.findFirst({
          where: { id: vResult.data.insurance_plan_id, isActive: true },
          select: { id: true, price: true, nameAr: true },
        });

        if (!insurancePlan) {
          return NextResponse.json(
            { success: false, dignity_preserved: true, message_ar: 'خطة التأمين المختارة غير موجودة أو غير مفعلة', message_en: 'Selected insurance plan not found or inactive', code: 'INVALID_INSURANCE_PLAN' },
            { status: 400 }
          );
        }
      } else {
        insurancePlan = await db.insurancePlan.findFirst({
          where: { isActive: true },
          orderBy: { price: 'asc' },
          select: { id: true, price: true, nameAr: true },
        });
      }

      insuranceFee = insurancePlan?.price ?? 0;
      calculatedTotalPrice += insuranceFee;
    }

    const productName = vResult.data.product_name ?? product.nameAr ?? product.name;
    const productImage = vResult.data.product_image ?? product.primaryImage;

    // Fetch renter and vendor info for contract parties
    const [renter, vendor] = await Promise.all([
      db.user.findUnique({
        where: { id: session.userId },
        select: { id: true, firstName: true, lastName: true, email: true, phone: true },
      }),
      product.vendorId
        ? db.vendor.findUnique({
            where: { id: product.vendorId },
            select: { id: true, name: true, nameAr: true, city: true },
          })
        : Promise.resolve(null),
    ]);

    const parties = JSON.stringify([
      {
        role: 'renter',
        name: renter ? `${renter.firstName || ''} ${renter.lastName || ''}`.trim() : 'Unknown',
        email: renter?.email ?? null,
        phone: renter?.phone ?? null,
      },
      {
        role: 'owner',
        name: vendor?.nameAr || vendor?.name || 'STANDARD.Rent',
        city: vendor?.city ?? null,
      },
    ]);

    const booking = await db.booking.create({
      data: {
        userId: session.userId,
        productId: product_id,
        productName,
        productImage,
        startDate: start_date,
        endDate: end_date,
        totalPrice: calculatedTotalPrice,
        status: 'pending',
        escrowStatus: vResult.data.escrow_status ?? 'none',
        hasInsurance: vResult.data.has_insurance ?? false,
        extraServices: vResult.data.extra_services ? JSON.stringify(vResult.data.extra_services) : '[]',
        quantity,
        size: vResult.data.size ?? null,
        color: vResult.data.color ?? null,
        notes: vResult.data.notes ?? null,
      },
    });

    // Auto-create a draft contract for the booking
    await db.contract.create({
      data: {
        bookingId: booking.id,
        status: 'draft',
        parties,
        terms: `عقد إيجار ${productName} — من ${start_date} إلى ${end_date}`,
      },
    });

    const data = {
      id: booking.id,
      user_id: booking.userId,
      product_id: booking.productId,
      product_name: booking.productName,
      product_image: booking.productImage,
      start_date: booking.startDate,
      end_date: booking.endDate,
      total_price: booking.totalPrice,
      status: booking.status,
      escrow_status: booking.escrowStatus,
      has_insurance: booking.hasInsurance,
      extra_services: JSON.parse(booking.extraServices),
      quantity: booking.quantity,
      size: booking.size,
      color: booking.color,
      notes: booking.notes,
      created_at: booking.createdAt.toISOString(),
      updated_at: booking.updatedAt.toISOString(),
    };

    return NextResponse.json({ success: true, dignity_preserved: true, data }, { status: 201 });
  } catch (error) {
    logger.error('Booking Create API', 'Error', error);
    return NextResponse.json(
      { success: false, dignity_preserved: true, message_en: 'Internal server error', code: 'INTERNAL_ERROR' },
      { status: 500 }
    );
  }
}
