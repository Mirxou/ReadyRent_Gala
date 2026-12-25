import { NextRequest, NextResponse } from "next/server";
import { bestEffort, errorMessage, logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { checkCreateRateLimit, getClientIp } from "@/lib/rate-limiter";

// ═══════════════════════════════════════════════════════════════════
// Service Booking API — إنشاء حجز لخدمة مناسبة (نقل من القديم)
// القديم: /api/services/book — مصادمة جلسة + { serviceId, date, phone, notes }
// الجديد: مصادقة sr_session + عقد ثابت:
//   { serviceId: string, preferredDate?: string, notes?: string, artisanId?: string }
// ينشئ صفاً في Booking (pending) بلا حركة مالية — مثل نواة bookings.
// ═══════════════════════════════════════════════════════════════════

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: NextRequest) {
  try {
    // المصادة (بوابة الجلسة الموحدة: 401 بلا جلسة)
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    // درع المعدّل (نفس معرف القديم: 20 عملية إنشاء/دقيقة لكل IP)
    const rl = await checkCreateRateLimit(getClientIp(req));
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة جداً — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const serviceId = typeof body?.serviceId === "string" ? body.serviceId : "";
    if (!serviceId) {
      return NextResponse.json(
        { error: "معرّف الخدمة مطلوب" },
        { status: 400 }
      );
    }

    const preferredDate =
      typeof body?.preferredDate === "string" && body.preferredDate
        ? body.preferredDate
        : null;

    // تحقق التاريخ (من القديم: التاريخ مطلوب — هنا اختياري لكن إن وُجد فليكن صالحاً)
    if (preferredDate) {
      if (!DATE_RE.test(preferredDate) || isNaN(new Date(`${preferredDate}T00:00:00`).getTime())) {
        return NextResponse.json(
          { error: "تاريخ غير صالح — استخدم صيغة YYYY-MM-DD" },
          { status: 400 }
        );
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (new Date(`${preferredDate}T00:00:00`) < today) {
        return NextResponse.json(
          { error: "لا يمكن حجز خدمة بتاريخ ماضٍ — اختر تاريخاً اليوم أو بعده" },
          { status: 400 }
        );
      }
    }

    const notes =
      typeof body?.notes === "string" && body.notes.trim()
        ? body.notes.trim().slice(0, 500)
        : null;

    const artisanId =
      typeof body?.artisanId === "string" && body.artisanId ? body.artisanId : null;
    if (artisanId) {
      const artisan = await db.artisan.findUnique({
        where: { id: artisanId },
        select: { id: true },
      });
      if (!artisan) {
        return NextResponse.json(
          { error: "الحرفي المحدد غير موجود" },
          { status: 400 }
        );
      }
    }

    // البحث عن الخدمة (حرفي من القديم)
    const service = await db.localGuideService.findUnique({
      where: { id: serviceId },
      include: { category: true },
    });
    if (!service) {
      return NextResponse.json(
        { error: "الخدمة المطلوبة غير موجودة" },
        { status: 404 }
      );
    }

    // إنشاء الحجز — productId فارغ (لا علاقة بمنتج كراء)
    // عقد العمود الواحد: extraServices مصفوفة سلاسل حصراً — القارئ
    // الوحيد (safeParseExtra) يتعامل مع المصفوفة، وشكل الوصفي الكائني
    // كان كتابة ميتة بلا مستهلكين (grep صفر). البادئات تميز الدورين.
    const booking = await db.booking.create({
      data: {
        userId: user.id,
        productId: null,
        productName: service.nameAr,
        productImage: service.imageUrl,
        startDate: preferredDate,
        endDate: preferredDate,
        notes,
        status: "pending",
        escrowStatus: "none",
        totalPrice: 0,
        quantity: 1,
        extraServices: JSON.stringify(
          ["service:" + service.id, ...(artisanId ? ["artisan:" + artisanId] : [])]
        ),
      },
    });

    // إشعار للمستخدم (من القديم — أفضل جهد، لا يفشل الطلب)
    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "booking",
          title: "تم استلام طلب حجز الخدمة",
          message: `تم استلام طلب حجز "${service.nameAr}"${
            preferredDate ? ` بتاريخ ${preferredDate}` : ""
          }. سنتواصل معك قريباً.`,
        },
      })
      .catch(bestEffort("api/services", "best-effort service booking notification failed"));

    return NextResponse.json(
      {
      booking: {
        id: booking.id,
        status: booking.status,
        productName: booking.productName,
        productImage: booking.productImage,
        startDate: booking.startDate,
        notes: booking.notes,
        serviceId: service.id,
        message: `تم تأكيد طلب حجز "${service.nameAr}" بنجاح — سنتواصل معك قريباً`,
      },
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/services/book", "service booking POST error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر معالجة الحجز — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
