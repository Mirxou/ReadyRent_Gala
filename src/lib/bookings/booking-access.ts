// ═══ STANDARD — بوابة الوصول إلى الحجوزات (المصدر الوحيد) ═══
// مستخرجة من booking-core (درس hub-gravity: ملف 1223 سطراً كان
// يجرّ 4 مسارات نزاع ومساري عقود على دالتي وصول فقط — النطاقات
// المتقاطعة تستورد من هنا مباشرة بلا مرور على منطق المال).
import { db } from "@/lib/db";
import { isStaff } from "@/lib/roles";

/** قرار الوصول للحجز — اتحاد مفصول يمنع التوليفات المستحيلة
 *  (لا role بلا allowed، ولا allowed=true بلا دور). */
export type BookingAccessDecision =
  | { allowed: true; role: "owner" | "admin" | "vendor" }
  | { allowed: false; role: null };

/** يفصل دور الوصول للحجز: owner|admin|vendor + علم allowed —
 *  تسمية resolve* مواءمة لعائلة resolveDisputeViewerRole (الاسم can* كان يعِدُ Predicate ولا يعيده). */
export async function resolveBookingAccess(
  userId: string,
  booking: { userId: string | null; productId: string | null }
): Promise<BookingAccessDecision> {
  if (booking.userId === userId) return { allowed: true, role: "owner" as const };
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (isStaff(user?.role)) {
    return { allowed: true, role: "admin" as const };
  }
  if (booking.productId) {
    const product = await db.product.findUnique({
      where: { id: booking.productId },
      select: { vendorId: true },
    });
    if (product?.vendorId) {
      const vendor = await db.vendor.findUnique({
        where: { id: product.vendorId },
        select: { userId: true },
      });
      if (vendor?.userId === userId) return { allowed: true, role: "vendor" as const };
    }
  }
  return { allowed: false, role: null };
}

/** دور مشاهد النزاع: صاحب النزاع → بائع منتج الحجز → إدارة — كان منسوخاً
 *  حرفياً في 4 مسارات نزاع ([id]/messages/evidence/history). */
export async function resolveDisputeViewerRole(
  userId: string,
  userRole: string,
  dispute: {
    userId: string | null;
    booking?: { userId: string | null; productId: string | null } | null;
  }
): Promise<"owner" | "vendor" | "admin" | "staff" | "none"> {
  if (dispute.userId === userId || dispute.booking?.userId === userId) {
    return "owner";
  }
  const authz = await resolveBookingAccess(
    userId,
    dispute.booking ?? { userId: null, productId: null }
  );
  if (authz.allowed) {
    if (authz.role === "vendor") return "vendor";
    return userRole === "staff" ? "staff" : "admin";
  }
  return "none";
}
