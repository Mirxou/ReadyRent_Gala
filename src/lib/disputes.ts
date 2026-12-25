// ═══ STANDARD — مساعدات نطاق النزاعات (المصدر الوحيد) ═══
// درس find_vendor_user_id_triplicated: سلسلة المنتج→المتجر كانت
// منسوخة حرفيّاً في ثلاثة مسارات نزاعات؛ حلّ معرّف المتجر واحد هنا
// والبقية تستورد — أي تغيير في قاعدة الحلّ يُطبَّق مرة واحدة.
import { db } from "@/lib/db";

/** آخر حلقة مشتركة: productId → vendorId (بلا تخمين ولا صفوف زائدة). */
async function resolveVendorId(productId: string | null): Promise<string | null> {
  if (!productId) return null;
  const product = await db.product.findUnique({
    where: { id: productId },
    select: { vendorId: true },
  });
  return product?.vendorId ?? null;
}

/** معرّف المستخدم صاحب المتجر صاحب المنتج — تحديد ضيق (userId فقط). */
export async function findVendorUserId(
  productId: string | null
): Promise<string | null> {
  const vendorId = await resolveVendorId(productId);
  if (!vendorId) return null;
  const vendor = await db.vendor.findUnique({
    where: { id: vendorId },
    select: { userId: true },
  });
  return vendor?.userId ?? null;
}

/** صف المتجر لحكم النزاع (مالك، اسم عربي/لاتيني، حالة التوثيق). */
export type DisputeVendorRow = {
  userId: string | null;
  nameAr: string;
  name: string;
  isVerified: boolean;
};

export async function findVendorForDispute(
  productId: string | null
): Promise<DisputeVendorRow | null> {
  const vendorId = await resolveVendorId(productId);
  if (!vendorId) return null;
  return db.vendor.findUnique({
    where: { id: vendorId },
    select: { userId: true, nameAr: true, name: true, isVerified: true },
  });
}
