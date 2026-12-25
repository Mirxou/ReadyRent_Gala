// ═══════════════════════════════════════════════════════════════
// STANDARD — بوابة ربط المتجر (المصدر الوحيد)
// استُحدثت بموجة X: requireVendor كانت حبيسة مسار kyb بينما أعادت
// مسارات المورد الأخرى تنفيذ الربط مضمناً بدلالات إشراف متباينة
// ورسالتي 404 منحرفتين. البوابة هنا تجمع: جلسة+دور (auth-gate) +
// ربط متجر (userId) + وضع الإشراف المسمّى القابل للبحث.
// ═══════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from "next/server";
import { Prisma, Vendor } from "@prisma/client";
import { db } from "@/lib/db";
import { requireRole, type SessionUser } from "@/lib/auth-gate";
import { VENDOR_AREA_ROLES, isAdmin } from "@/lib/roles";

/** رسالة 404 الوحيدة لربط المتجر — لا نصان منحرفان. */
export const VENDOR_NOT_BOUND_404 = "لم يتم ربط حسابك بمتجر — تواصل مع الإدارة";

/** وضع الإشراف: «read» يسمح للمدير بلا متجر بمعاينة أول متجر حسب
 *  الثقة (لوحات القيادة/التقارير)؛ «none» يرفض كل من لا متجر له
 *  (الطفرات: كتابة، سحب، KYB). الافتراضي «none» — الإشراف يُطلب
 *  صراحة في كل موقع استهلاك. */
export type VendorSupervision = "read" | "none";

export type VendorGateVendor<T> =
  T extends Prisma.VendorSelect ? Prisma.VendorGetPayload<{ select: T }> : Vendor;

export type VendorGateResult<T> =
  | { ok: true; user: SessionUser; vendor: VendorGateVendor<T> }
  | { ok: false; response: NextResponse };

/** جلسة + منطقة بائع + متجر مرتبط — رفض مبكر واحد باتحاد مفصول:
 *  { ok: true, user, vendor } أو { ok: false, response }. */
export async function requireVendor<
  T extends Prisma.VendorSelect | undefined = undefined
>(
  req: NextRequest,
  vendorSelect?: T,
  opts: { supervision?: VendorSupervision } = {}
): Promise<VendorGateResult<T>> {
  const gate = await requireRole(req, ...VENDOR_AREA_ROLES);
  if (!gate.ok) return gate;
  const user = gate.user;

  // البائع الحقيقي يُربط عبر userId حصراً؛ الإشراف (قراءة فقط) يسمح
  // للمدير بلا متجر بمعاينة أول متجر حسب الثقة — بطلب صريح لا بالصدفة.
  let vendor: VendorGateVendor<T> | null;
  if (vendorSelect !== undefined) {
    vendor = (await db.vendor.findFirst({
      where: { userId: user.id },
      select: vendorSelect,
    })) as VendorGateVendor<T> | null;
    if (!vendor && opts.supervision === "read" && isAdmin(user.role)) {
      vendor = (await db.vendor.findFirst({
        orderBy: { trustScore: "desc" },
        select: vendorSelect,
      })) as VendorGateVendor<T> | null;
    }
  } else {
    vendor = (await db.vendor.findFirst({ where: { userId: user.id } })) as VendorGateVendor<T> | null;
    if (!vendor && opts.supervision === "read" && isAdmin(user.role)) {
      vendor = (await db.vendor.findFirst({
        orderBy: { trustScore: "desc" },
      })) as VendorGateVendor<T> | null;
    }
  }

  if (!vendor) {
    return {
      ok: false,
      response: NextResponse.json({ error: VENDOR_NOT_BOUND_404 }, { status: 404 }),
    };
  }
  return { ok: true, user, vendor };
}
