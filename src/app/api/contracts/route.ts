import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { parseJsonArray } from "@/lib/session";

/**
 * GET /api/contracts — عقود المستخدم (كمستأجر) أو عقود بائعه (كمؤجر)
 * — دمج الرؤيتين القديمتين في استعلام واحد.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    // منتجات البائع المرتبطة بحساب المستخدم (إن وجدت)
    const myVendor = await db.vendor.findFirst({
      where: { userId: user.id },
      select: { id: true },
    });
    const vendorProductIds = myVendor
      ? (
          await db.product.findMany({
            where: { vendorId: myVendor.id },
            select: { id: true },
          })
        ).map((p) => p.id)
      : [];

    const contracts = await db.contract.findMany({
      where: {
        OR: [
          { booking: { userId: user.id } },
          { booking: { productId: { in: vendorProductIds } } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        booking: {
          select: {
            id: true,
            productName: true,
            startDate: true,
            endDate: true,
            totalPrice: true,
            status: true,
            userId: true,
            productId: true,
          },
        },
      },
    });

    return NextResponse.json({
      contracts: contracts.map((c) => {
        const parties = parseJsonArray(c.parties) as {
          role: string;
          name: string;
          signed?: boolean;
        }[];
        const viewerIsRenter = c.booking.userId === user.id;
        return {
          id: c.id,
          bookingId: c.bookingId,
          productName: c.booking.productName,
          startDate: c.booking.startDate,
          endDate: c.booking.endDate,
          totalPrice: c.booking.totalPrice,
          bookingStatus: c.booking.status,
          status: c.status,
          statusAr:
            c.status === "draft"
              ? "مسودة بانتظار التوقيع"
              : c.status === "signed"
                ? "موقّع"
                : c.status === "finalized"
                  ? "مُصاغ ومُبرم"
                  : c.status === "expired"
                    ? "منتهي (ملغى)"
                    : c.status,
          signedAt: c.signedAt,
          hasHash: !!c.contractHash,
          renterName: parties.find((p) => p.role === "renter")?.name ?? null,
          vendorName: parties.find((p) => p.role === "vendor")?.name ?? null,
          viewerRole: viewerIsRenter ? "renter" : "vendor",
          canSign: c.status === "draft" && viewerIsRenter,
          createdAt: c.createdAt,
        };
      }),
    });
  } catch (e) {
    console.error("contracts GET error:", e);
    return NextResponse.json({ error: "تعذّر تحميل العقود" }, { status: 500 });
  }
}
