// تنظيف شامل للكتالوج والبيانات التجريبية المعلقة قبل إعادة البذر
// (المرحلة 1: أبناء الحجز/المنتج؛ المرحلة 2: الكتالوج؛ المرحلة 3: المحتوى الثابت)
// B2 (Phase B): kybVerification أضيف للمرحلة 1 — علاقته بـ Vendor صارت
// Restrict (سجل امتثال لا يُمحى تلقائياً) فيجب حذفه قبل حذف البائع.
// H5 (Phase H): insuranceClaim أضيف للمرحلة 1 — علاقاته Restrict على
// Booking/User/InsurancePlan فيجب حذفه قبل الحجوزات وقبل خطط التأمين
// (المرحلة 3 تمسحها بـ SQL خام).
import { PrismaClient } from '@prisma/client';
const db = new PrismaClient();
async function main() {
  // المرحلة 1 — أبناء الحجوزات والمنتجات (بيانات العرض التجريبي)
  await db.ledgerEntry.deleteMany();
  await db.refundRecord.deleteMany();
  await db.payoutRecord.deleteMany();
  await db.payoutRequest.deleteMany();
  await db.platformRevenue.deleteMany();
  await db.transaction.deleteMany();
  await db.payment.deleteMany();
  await db.kybVerification.deleteMany();
  await db.contract.deleteMany();
  await db.returnRequest.deleteMany();
  await db.disputeMessage.deleteMany();
  await db.dispute.deleteMany();
  await db.insuranceClaim.deleteMany();
  await db.notification.deleteMany();
  await db.cartItem.deleteMany();
  await db.wishlist.deleteMany();
  await db.waitlistItem.deleteMany();
  await db.review.deleteMany();
  await db.booking.deleteMany();
  // المرحلة 2 — الكتالوج
  await db.bundleItem.deleteMany();
  await db.bundle.deleteMany();
  await db.product.deleteMany();
  await db.category.deleteMany();
  await db.vendor.deleteMany();
  await db.artisan.deleteMany();
  // المرحلة 3 — المحتوى الثابت للبذر
  await db.$executeRawUnsafe('DELETE FROM local_guide_categories');
  await db.$executeRawUnsafe('DELETE FROM local_guide_services');
  await db.$executeRawUnsafe('DELETE FROM cms_pages');
  await db.$executeRawUnsafe('DELETE FROM blog_posts');
  await db.$executeRawUnsafe('DELETE FROM subscription_plans');
  await db.$executeRawUnsafe('DELETE FROM insurance_plans');
  console.log('WIPE OK — 3 مراحل');
}
main().finally(() => db.$disconnect());
