import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { canManageBooking, ensureContract } from "@/lib/booking-core";

// ═══════════════════════════════════════════════════════════════
// POST /api/contracts/generate — توليد مسودة عقد لحجز مؤكد/نشط
// تكيّف عن donor: بناء العقد هنا لا يُكرَّد إطلاقاً — يُعاد استخدام
// ensureContract من src/lib/booking-core.ts (المصدر الموحّد الذي يستخدمه
// السداد وإنشاء الحجز أيضاً: شروط 9 بنود + بصمة SHA-256 + أطراف + لقطة).
// الاختلافات عن donor (موثّقة):
//   • «النمط الجبّار»: إذا وُجد عقد للحجز يُعاد كما هو (created:false)
//     بدل رفض 409 — عملية خالية من الآثار الجانبية.
//   • التفويض: صاحب الحجز أو الإدارة (admin/staff) — البائع مرفوض
//     (نمط donor: Owner-or-admin).
//   • الإشعار يذهب لصاحب الحجز (الموقّع على المسودة) لا للمُولّد.
// ═══════════════════════════════════════════════════════════════

/** POST — صاحب الحجز أو الإدارة؛ حجز مؤكد/نشط بلا عقد. */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const bookingId = typeof body?.bookingId === "string" ? body.bookingId : "";
    if (!bookingId) {
      return NextResponse.json(
        { error: "معرّف الحجز مطلوب" },
        { status: 400 }
      );
    }

    const booking = await db.booking.findUnique({ where: { id: bookingId } });
    if (!booking) {
      return NextResponse.json({ error: "الحجز غير موجود" }, { status: 404 });
    }

    // الحجوزات المؤكدة/النشطة فقط (منطق القديم BUG-4)
    if (booking.status !== "confirmed" && booking.status !== "active") {
      return NextResponse.json(
        { error: "لا يمكن إنشاء عقد إلا لحجز مؤكد أو نشط" },
        { status: 400 }
      );
    }

    // التفويض: صاحب الحجز أو الإدارة — البائع خارج النمط (Owner-or-admin)
    const authz = await canManageBooking(user.id, booking);
    if (!authz.allowed) {
      return NextResponse.json(
        { error: "غير مصرّح بتوليد عقد لهذا الحجز" },
        { status: 403 }
      );
    }
    if (authz.as === "vendor") {
      return NextResponse.json(
        { error: "توليد العقد متاح للمستأجر أو الإدارة فقط" },
        { status: 403 }
      );
    }

    // نمط جبّار: عائد العقد القائم كما هو
    const existing = await db.contract.findFirst({ where: { bookingId } });
    if (existing) {
      return NextResponse.json({
        contract: {
          id: existing.id,
          bookingId: existing.bookingId,
          status: existing.status,
          hasHash: !!existing.contractHash,
        },
        created: false,
      });
    }

    // إعادة الاستخدام الحرفي لمحرك العقود الموحّد (لا ازدواجية)
    const contract = await ensureContract(bookingId);
    if (!contract) {
      return NextResponse.json(
        { error: "تعذّر توليد العقد — الحجز بلا مستأجر مرتبط" },
        { status: 400 }
      );
    }

    // إشعار صاحب الحجز (الموقّع المستهدف) — القديم شعر مُولّد الجلسة
    if (booking.userId) {
      await db.notification
        .create({
          data: {
            userId: booking.userId,
            type: "booking",
            title: "تم إنشاء عقد إيجارك",
            message: `تم إنشاء مسودة عقد رقمي لحجز «${booking.productName ?? "منتج"}» (بصمة SHA-256 مسجلة). راجع البنود ووقّع.`,
          },
        })
        .catch(() => {});
    }

    return NextResponse.json(
      {
        contract: {
          id: contract.id,
          bookingId: contract.bookingId,
          status: contract.status,
          hasHash: !!contract.contractHash,
        },
        created: true,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("contract generate error:", e);
    return NextResponse.json(
      { error: "تعذّر توليد العقد — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
