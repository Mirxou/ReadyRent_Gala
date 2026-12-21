import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";

/** GET /api/vendors — البائعون السياديون */
export async function GET(_req: NextRequest) {
  try {
    const vendors = await db.vendor.findMany({
      where: { isActive: true },
      orderBy: [{ isVerified: "desc" }, { rating: "desc" }, { trustScore: "desc" }],
      take: 24,
    });

    return NextResponse.json({
      vendors: vendors.map((v) => ({
        id: v.id,
        nameAr: v.nameAr,
        descriptionAr: v.descriptionAr,
        city: v.city,
        location: v.location,
        rating: v.rating,
        trustScore: v.trustScore,
        productsCount: v.productsCount,
        totalSales: v.totalSales,
        logo: v.logo ?? v.avatar,
        isVerified: v.isVerified,
        joinedDate: v.joinedDate,
      })),
    });
  } catch (e) {
    logger.error("api/api/vendors", "vendors error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل البائعين — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
