import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionFromRequest, authRequiredResponse } from '@/lib/auth-server';

// Vendor Dashboard API - Stats, recent bookings, product overview

export async function GET(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (!session) return authRequiredResponse();

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, role: true, firstName: true, lastName: true },
  });

  if (!user || (user.role !== 'vendor' && user.role !== 'admin')) {
    return NextResponse.json(
      { success: false, dignity_preserved: true, message_ar: 'غير مصرح', message_en: 'Unauthorized', code: 'FORBIDDEN' },
      { status: 403 }
    );
  }

  let vendorIds: string[] = [];
  let primaryVendor: { id: string; business_name_ar: string; status: string } | null = null;

  if (user.role === 'admin') {
    const allVendors = await db.vendor.findMany({ select: { id: true, name: true, nameAr: true, isActive: true } });
    vendorIds = allVendors.map(v => v.id);
    const first = allVendors[0];
    if (first) {
      primaryVendor = { id: first.id, business_name_ar: first.nameAr || first.name || 'مورد', status: first.isActive ? 'active' : 'inactive' };
    }
  } else {
    // Match the user's vendor profile: by linked userId first (reliable),
    // then fall back to name matching (legacy rows without userId).
    const linked = await db.vendor.findFirst({
      where: { userId: user.id },
      select: { id: true, name: true, nameAr: true, isActive: true },
    });
    if (linked) {
      vendorIds = [linked.id];
      primaryVendor = { id: linked.id, business_name_ar: linked.nameAr || linked.name || 'مورد', status: linked.isActive ? 'active' : 'inactive' };
    } else {
      // Self-heal legacy vendor accounts (role=vendor, profile never created):
      // create the missing Vendor profile on first dashboard visit so the
      // seller journey works end-to-end regardless of account age.
      const createdVendor = await db.vendor.create({
        data: {
          name: [user.firstName, user.lastName].filter(Boolean).join(' ') || 'مورد',
          nameAr: [user.firstName, user.lastName].filter(Boolean).join(' ') || 'مورد',
          userId: user.id,
          isActive: true,
          joinedDate: new Date().toISOString().slice(0, 10),
        },
      });
      vendorIds = [createdVendor.id];
      primaryVendor = { id: createdVendor.id, business_name_ar: createdVendor.nameAr, status: 'active' };
    }
  }

  const vendorProducts = vendorIds.length > 0
    ? await db.product.findMany({
        where: { vendorId: { in: vendorIds } },
        select: { id: true, name: true, nameAr: true, pricePerDay: true, isAvailable: true, rating: true, vendorId: true, createdAt: true },
      })
    : [];

  const productIds = vendorProducts.map(p => p.id);

  const bookings = productIds.length > 0
    ? await db.booking.findMany({
        where: { productId: { in: productIds } },
        select: { id: true, status: true, totalPrice: true, createdAt: true, productName: true },
        orderBy: { createdAt: 'desc' },
      })
    : [];

  const totalRevenue = bookings.filter(b => b.status === 'completed' || b.status === 'active').reduce((sum, b) => sum + b.totalPrice, 0);
  const activeBookings = bookings.filter(b => ['pending', 'confirmed', 'active'].includes(b.status)).length;
  const completedBookings = bookings.filter(b => b.status === 'completed').length;
  const avgRating = vendorProducts.length > 0 ? vendorProducts.reduce((sum, p) => sum + p.rating, 0) / vendorProducts.length : 0;

  return NextResponse.json({
    success: true, dignity_preserved: true,
    data: {
      vendor: primaryVendor,
      stats: {
        totalProducts: vendorProducts.length,
        activeProducts: vendorProducts.filter(p => p.isAvailable).length,
        totalBookings: bookings.length,
        activeBookings,
        completedBookings,
        totalRevenue,
        avgRating: Math.round(avgRating * 10) / 10,
      },
      recentBookings: bookings.slice(0, 5).map(b => ({ id: b.id, status: b.status, total_price: b.totalPrice, product_name: b.productName, created_at: b.createdAt.toISOString() })),
      products: vendorProducts.slice(0, 10).map(p => ({ id: p.id, name: p.name, name_ar: p.nameAr, price_per_day: p.pricePerDay, is_available: p.isAvailable, rating: p.rating, created_at: p.createdAt.toISOString() })),
    },
  });
}
