import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { parseJsonArray } from "@/lib/utils";
import { computeContractHash } from "@/lib/bookings/contract-terms";
import { resolveBookingAccess } from "@/lib/bookings/booking-access";

/**
 * GET /api/contracts/[id] — نص العقد الكامل + الأطراف + البصمة.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    const { id } = await params;

    const contract = await db.contract.findUnique({
      where: { id },
      include: { booking: true },
    });
    if (!contract) {
      return NextResponse.json({ error: "العقد غير موجود" }, { status: 404 });
    }

    const authz = await resolveBookingAccess(user.id, contract.booking);
    if (!authz.allowed) {
      return NextResponse.json({ error: "غير مصرّح بالوصول لهذا العقد" }, { status: 403 });
    }

    const parties = parseJsonArray<{       role: string;       name: string;       email: string;       signed?: boolean;     }>(contract.parties);

    return NextResponse.json({
      contract: {
        id: contract.id,
        bookingId: contract.bookingId,
        status: contract.status,
        isFinalized: contract.isFinalized,
        terms: contract.terms,
        contractHash: contract.contractHash,
        verified:
          contract.terms && contract.contractHash
            ? computeContractHash(contract.terms, contract.bookingId) ===
              contract.contractHash
            : null,
        parties,
        renterSignature: contract.renterSignature,
        signedAt: contract.signedAt,
        createdAt: contract.createdAt,
        updatedAt: contract.updatedAt,
        booking: {
          id: contract.booking.id,
          productName: contract.booking.productName,
          startDate: contract.booking.startDate,
          endDate: contract.booking.endDate,
          totalPrice: contract.booking.totalPrice,
        },
      },
    });
  } catch (e) {
    logger.error("api/api/contracts/[id]", "contract detail GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تحميل العقد" }, { status: 500 });
  }
}
