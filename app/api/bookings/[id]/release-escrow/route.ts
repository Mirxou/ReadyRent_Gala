import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionFromRequest, authRequiredResponse } from '@/lib/auth-server';
import { logger } from '@/lib/logger';
import { computeContractHash } from '@/lib/contract-terms';

// ═══════════════════════════════════════════════════════════════
// POST /api/bookings/[id]/release-escrow
// LEGAL: Algerian Law 18-05 Article 17 — Delivery Receipt
// Chargily Pay has NO refund/payout API → manual money-out (Yassir model)
// P0 Fix: Idempotency key support (Idempotency-Key header)
// ═══════════════════════════════════════════════════════════════
import { withIdempotency } from '@/lib/idempotency';

async function handleReleaseEscrow(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionFromRequest(request);
  if (!session) return authRequiredResponse();

  try {
    const { id } = await params;

    // ── Fetch booking with product + user role ──
    const booking = await db.booking.findUnique({
      where: { id },
      include: {
        product: { select: { id: true, name: true, nameAr: true, vendorId: true } },
      },
    });

    if (!booking) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'الحجز غير موجود',
          message_en: 'Booking not found',
          code: 'NOT_FOUND',
        },
        { status: 404 }
      );
    }

    // ── Authorization: booking owner OR admin/staff ──
    const isOwner = booking.userId === session.userId;
    const user = await db.user.findUnique({
      where: { id: session.userId },
      select: { role: true },
    });
    const isAdmin = user?.role === 'admin' || user?.role === 'staff';

    if (!isOwner && !isAdmin) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'غير مصرح بتحرير الضمان لهذا الحجز',
          message_en: 'Not authorized to release escrow for this booking',
          code: 'FORBIDDEN',
        },
        { status: 403 }
      );
    }

    // ── Validation: escrow must be 'held' AND status must be 'confirmed' or 'active' ──
    if (booking.escrowStatus !== 'held') {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: `حالة الضمان "${booking.escrowStatus}" غير صالحة — يجب أن تكون محتجزة`,
          message_en: `Escrow status "${booking.escrowStatus}" is invalid — must be held`,
          code: 'INVALID_ESCROW_STATUS',
        },
        { status: 400 }
      );
    }

    if (booking.status !== 'confirmed' && booking.status !== 'active') {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: `حالة الحجز "${booking.status}" غير صالحة — يجب أن تكون مؤكدة أو نشطة`,
          message_en: `Booking status "${booking.status}" is invalid — must be confirmed or active`,
          code: 'INVALID_BOOKING_STATUS',
        },
        { status: 400 }
      );
    }

    if (!booking.userId) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'الحجز لا يملك مستخدم',
          message_en: 'Booking has no associated user',
          code: 'INVALID_BOOKING',
        },
        { status: 400 }
      );
    }

    // ── Find payment for this booking ──
    const payment = await db.payment.findFirst({
      where: { bookingId: id },
    });

    if (!payment) {
      return NextResponse.json(
        {
          success: false,
          dignity_preserved: true,
          message_ar: 'لم يتم العثور على دفعة لهذا الحجز',
          message_en: 'No payment found for this booking',
          code: 'PAYMENT_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    // ── Find contract for this booking ──
    const contract = await db.contract.findFirst({
      where: { bookingId: id },
    });

    // ── Compute contract hash using the SAME deterministic function as generate ──
    let contractHash = contract?.contractHash || null;
    if (!contractHash && contract) {
      // Fallback: recompute from contract.terms if hash was missing
      contractHash = computeContractHash(contract.terms || '', id);
    }

    const vendorId = booking.product?.vendorId ?? null;

    // ── Platform commission (revenue model — was: 0%) ──
    // Rate per vendor (Vendor.commissionRate), fallback 10%.
    // Money flow: customer pays full amount via Chargily → platform keeps fee → pays out net to vendor.
    const vendorProfile = vendorId
      ? await db.vendor.findUnique({ where: { id: vendorId }, select: { commissionRate: true, name: true } })
      : null;
    const commissionRate = vendorProfile?.commissionRate ?? 10; // % default
    const platformFeeRounded = Math.round((booking.totalPrice * commissionRate) / 100);
    const vendorNetAmount = booking.totalPrice - platformFeeRounded;

    // ── Single transaction: all-or-nothing ──
    const result = await db.$transaction(async (tx) => {
      // (a) Update booking escrow + status
      const updatedBooking = await tx.booking.update({
        where: { id },
        data: {
          escrowStatus: 'released',
          status: 'completed',
        },
      });

      // (b) Update payment escrow + status
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          escrowStatus: 'released',
          status: 'released',
        },
      });

      // (c) Create ESCROW_RELEASED transaction
      const txRecord = await tx.transaction.create({
        data: {
          userId: booking.userId!,
          type: 'ESCROW_RELEASED',
          amount: booking.totalPrice,
          referenceId: booking.id,
          note: 'تحرير الضمان — وصل استلام مسجل (مادة 17 من القانون 18-05)',
        },
      });

      // (d) Finalize contract
      if (contract) {
        await tx.contract.update({
          where: { id: contract.id },
          data: {
            status: 'finalized',
            isFinalized: true,
            contractHash,
          },
        });
      }

      // (e) Notification for renter — delivery receipt confirmed (Article 17)
      await tx.notification.create({
        data: {
          userId: booking.userId!,
          type: 'financial',
          title: 'تحرير الضمان',
          message:
            'تم تحرير المبلغ للمؤجر — وصل الاستلام مسجل (مادة 17)',
        },
      });

      // (f) Notification for vendor (if product has vendorId)
      //     NOTE: The Vendor model does not have a userId field.
      //     The PayoutRecord below tracks the vendor payout obligation.
      //     Vendor outreach is handled out-of-band by admin/staff.
      //     Skipping user-level notification for vendor.

      // (g) Create PayoutRecord (Yassir model: manual money-out)
      //     amount = vendor NET after platform commission (was: 100% of booking total)
      let payoutRecord: { id: string } | null = null;
      if (vendorId) {
        const created = await tx.payoutRecord.create({
          data: {
            bookingId: booking.id,
            vendorId,
            userId: booking.userId!,
            amount: vendorNetAmount,
            status: 'pending_payout',
            notes: `تحرير ضمان حجز #${booking.id} — المادة 17 (وصل استلام) | إجمالي: ${booking.totalPrice} دج — عمولة المنصة (${commissionRate}%): ${platformFeeRounded} دج — صافي المؤجر: ${vendorNetAmount} دج`,
          },
          select: { id: true },
        });
        payoutRecord = created;
      }

      // (h) Record platform revenue in the ledger (أرباح المنصة)
      if (platformFeeRounded > 0) {
        await tx.platformRevenue.create({
          data: {
            source: 'commission',
            amount: platformFeeRounded,
            bookingId: booking.id,
            rate: commissionRate,
            note: `عمولة حجز #${booking.id} (${commissionRate}%) — إجمالي ${booking.totalPrice} دج`,
          },
        });
      }

      return { updatedBooking, txRecord, payoutRecord };
    });

    logger.info(
      'Escrow Release',
      `Escrow released for booking ${id} — Article 17 delivery receipt`,
      {
        bookingId: id,
        userId: session.userId,
        paymentId: payment.id,
        contractId: contract?.id ?? null,
        vendorId,
        payoutRecordId: result.payoutRecord?.id ?? null,
        platformFee: platformFeeRounded,
        vendorNetAmount,
      }
    );

    return NextResponse.json({
      success: true,
      dignity_preserved: true,
      data: {
        id: result.updatedBooking.id,
        status: result.updatedBooking.status,
        escrow_status: result.updatedBooking.escrowStatus,
        payout_record_id: result.payoutRecord?.id ?? null,
        platform_fee: platformFeeRounded,
        vendor_net_amount: vendorNetAmount,
        commission_rate: commissionRate,
      },
    });
  } catch (error) {
    logger.error('Escrow Release API', 'Error releasing escrow', error);
    return NextResponse.json(
      {
        success: false,
        dignity_preserved: true,
        message_ar: 'حدث خطأ أثناء تحرير الضمان',
        message_en: 'An error occurred while releasing escrow',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 }
    );
  }
}

// Export with idempotency wrapper (24h TTL)
export const POST = withIdempotency(handleReleaseEscrow, { ttlSeconds: 24 * 60 * 60 });
