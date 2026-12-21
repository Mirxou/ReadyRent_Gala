import { canManageVendorArea, isAdmin } from "@/lib/roles";
import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * GET /api/vendors/accounting/report — وحدة «محاسبة مورّد» (درس DoorLoop:
 * عمق B2B محاسبي كامل = ميزة احتفاظ للموردين المحترفين).
 *
 * تقرير أرباح/طلبات للبائع من بيانات الحجوزات الفعلية — الحسابات
 * تطابق حرفياً معادلة التحرير في booking-core.ts (releaseEscrow):
 *   عمولة كاملة = round(totalPrice × commissionRate / 100)
 *   حصة تُقتطع من المؤجر وقت التحرير حسب feePayer:
 *     vendor → العمولة كاملة | renter → صفر | split → الكامل − النصف
 *   صافي المورّد = totalPrice − حصة المؤجر المقتطعة
 * إضافة: حصة المستأجر المسجّلة وقت السداد (platform_revenue) تُحتسب
 * عمولةً للمنصة أيضاً — صافي المورّد لا يمسّها أصلاً (renter → صافٍ كامل).
 *
 * الأقسام: ملخص | شهري (12 شهراً) | أعلى المنتجات | آخر الطلبات.
 * التفويض: دور vendor (متجره) أو admin (وضع إشراف — أول متجر).
 */

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageVendorArea(user.role)) {
      return NextResponse.json(
        { error: "وحدة المحاسبة مخصّصة للبائعين المحترفين" },
        { status: 403 }
      );
    }

    let vendor = await db.vendor.findFirst({ where: { userId: user.id } });
    if (!vendor && isAdmin(user.role)) {
      vendor = await db.vendor.findFirst({ orderBy: { trustScore: "desc" } });
    }
    if (!vendor) {
      return NextResponse.json(
        { error: "لا يملك هذا الحساب متجراً مرتبطاً" },
        { status: 404 }
      );
    }

    const rate = vendor.commissionRate ?? 10;

    const bookings = await db.booking.findMany({
      where: { product: { vendorId: vendor.id } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        productName: true,
        productId: true,
        startDate: true,
        endDate: true,
        totalPrice: true,
        status: true,
        escrowStatus: true,
        feePayer: true,
        recurrence: true,
        cyclePrice: true,
        renewalsLeft: true,
        createdAt: true,
      },
    });

    // ── اقتصاص دورة اكتمال الربح: المحاسبة على المكتمل (تحرير تم) ──
    const completed = bookings.filter((b) => b.status === "completed");

    const booked = (b: (typeof bookings)[number]) => {
      const full = Math.round((b.totalPrice * rate) / 100);
      const vendorSide =
        b.feePayer === "renter" ? 0 : b.feePayer === "split" ? full - Math.round(full / 2) : full;
      return {
        gross: b.totalPrice,
        commission: full, // عمولة المنصة الكلية (طرفا المستأجر والمؤجر معاً)
        vendorSideFee: vendorSide, // ما يُقتطع من المؤجر وقت التحرير
        net: b.totalPrice - vendorSide,
      };
    };

    let grossRevenue = 0;
    let netRevenue = 0;
    let commissionPaid = 0;

    // ── الشهري (آخر 12 شهراً) ──
    const monthlyMap = new Map<
      string,
      { orders: number; gross: number; net: number; commission: number }
    >();
    const monthKeys: string[] = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.toISOString().slice(0, 7); // YYYY-MM
      monthKeys.push(key);
      monthlyMap.set(key, { orders: 0, gross: 0, net: 0, commission: 0 });
    }

    // ── حسب المنتج ──
    const productMap = new Map<
      string,
      { name: string; orders: number; gross: number; net: number; commission: number }
    >();

    for (const b of completed) {
      const x = booked(b);
      grossRevenue += x.gross;
      netRevenue += x.net;
      commissionPaid += x.commission;

      const monthKey = b.createdAt.toISOString().slice(0, 7);
      const m = monthlyMap.get(monthKey);
      if (m) {
        m.orders++;
        m.gross += x.gross;
        m.net += x.net;
        m.commission += x.commission;
      }

      const pkey = b.productId ?? "unknown";
      const p = productMap.get(pkey) ?? {
        name: b.productName ?? "منتج محذوف",
        orders: 0,
        gross: 0,
        net: 0,
        commission: 0,
      };
      p.orders++;
      p.gross += x.gross;
      p.net += x.net;
      p.commission += x.commission;
      productMap.set(pkey, p);
    }

    // ── الضمان الجارِ (ضمان محتجز لم يُحرر بعد = دخل قادم) ──
    const escrowHeldNow = bookings
      .filter((b) => b.escrowStatus === "held")
      .reduce((sum, b) => sum + b.totalPrice, 0);
    const inFlight = bookings.filter((b) =>
      ["pending", "confirmed", "active"].includes(b.status)
    );
    const pendingValue = inFlight.reduce((sum, b) => sum + b.totalPrice, 0);
    const recurringActive = bookings.filter(
      (b) => b.recurrence !== "none" && ["confirmed", "active"].includes(b.status)
    );

    const topProducts = [...productMap.values()]
      .sort((a, b) => b.gross - a.gross)
      .slice(0, 5);

    const recentOrders = completed.slice(0, 20).map((b) => {
      const x = booked(b);
      return {
        id: b.id,
        productName: b.productName,
        startDate: b.startDate,
        endDate: b.endDate,
        recurrence: b.recurrence,
        gross: x.gross,
        commission: x.commission,
        net: x.net,
        feePayer: b.feePayer,
      };
    });

    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      vendor: {
        id: vendor.id,
        name: vendor.nameAr || vendor.name,
        commissionRate: rate,
      },
      summary: {
        completedOrders: completed.length,
        grossRevenue,
        netRevenue,
        commissionPaid,
        avgOrderValue: completed.length
          ? Math.round(grossRevenue / completed.length)
          : 0,
        escrowHeldNow,
        inFlightOrders: inFlight.length,
        pendingValue,
        recurringActiveCount: recurringActive.length,
        recurringProjectedRent: recurringActive.reduce(
          (sum, b) => sum + (b.cyclePrice || b.totalPrice) * (1 + b.renewalsLeft),
          0
        ),
      },
      monthly: monthKeys.map((k) => ({ month: k, ...monthlyMap.get(k)! })),
      topProducts,
      recentOrders,
    });
  } catch (e) {
    logger.error("api/api/vendors/accounting/report", "vendor accounting report error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر توليد تقرير المحاسبة" },
      { status: 500 }
    );
  }
}
