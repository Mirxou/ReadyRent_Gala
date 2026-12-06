import { db } from '../lib/db';
import { hashPassword } from '../lib/auth-server';

async function main() {
  // 1. Remove ad-hoc test accounts (sessions → bookings → products → vendor → user)
  for (const email of ['seller-test@standard.dz', 'vendor-ui-test@standard.dz']) {
    const u = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (u) {
      await db.session.deleteMany({ where: { userId: u.id } });
      const vendors = await db.vendor.findMany({ where: { userId: u.id }, select: { id: true } });
      for (const v of vendors) {
        const prods = await db.product.findMany({ where: { vendorId: v.id }, select: { id: true } });
        for (const p of prods) {
          // delete dependents first (FK: reviews, disputes, contracts, returns, transactions)
          const pBookings = await db.booking.findMany({ where: { productId: p.id }, select: { id: true } });
          for (const b of pBookings) {
            await db.review.deleteMany({ where: { bookingId: b.id } });
            await db.dispute.deleteMany({ where: { bookingId: b.id } });
            await db.contract.deleteMany({ where: { bookingId: b.id } });
            await db.returnRequest.deleteMany({ where: { bookingId: b.id } });
            await db.payment.deleteMany({ where: { bookingId: b.id } });
          }
          await db.booking.deleteMany({ where: { productId: p.id } });
          await db.cartItem.deleteMany({ where: { productId: p.id } });
          await db.review.deleteMany({ where: { productId: p.id } });
          await db.product.delete({ where: { id: p.id } });
        }
        await db.vendor.delete({ where: { id: v.id } });
      }
      await db.user.delete({ where: { id: u.id } });
      console.log('removed', email);
    }
  }

  // 2. Create the demo seller account (seeded-credentials pattern)
  const passwordHash = await hashPassword('seller123');
  const seller = await db.user.create({
    data: {
      email: 'seller@standard.dz',
      passwordHash,
      username: 'seller_dz',
      firstName: 'البائع',
      lastName: 'الذهبي',
      phone: '0555123456',
      role: 'vendor',
    },
  });
  await db.vendor.create({
    data: {
      name: 'البائع الذهبي',
      nameAr: 'متجر البائع الذهبي',
      descriptionAr: 'متجر تجريبي للبائعين ومقدمي الخدمات — منتجات وخدمات فاخرة للايجار اليومي',
      city: 'الجزائر',
      location: 'الجزائر',
      userId: seller.id,
      isActive: true,
      joinedDate: new Date().toISOString().slice(0, 10),
    },
  });
  console.log('created seller@standard.dz (vendor role + profile)');

  // 3. Give the demo seller one product in an existing category
  const cat = await db.category.findFirst({ select: { id: true } });
  const v = await db.vendor.findFirst({ where: { userId: seller.id }, select: { id: true } });
  if (cat && v) {
    await db.product.create({
      data: {
        name: 'Professional Camera Rental',
        nameAr: 'كاميرا احترافية للايجار اليومي',
        description: 'كاميرا كانون EOS احترافية مع عدسة 18-55مم وحقيبة — مثالية للتصوير والمشاريع',
        pricePerDay: 2500,
        isAvailable: true,
        slug: 'demo-seller-camera',
        categoryId: cat.id,
        vendorId: v.id,
      },
    });
    console.log('created demo product for seller');
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
