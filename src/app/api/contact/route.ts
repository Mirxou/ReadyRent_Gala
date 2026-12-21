import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { rateLimit, getClientIp } from "@/lib/rate-limiter";

/**
 * POST /api/contact — رسالة تواصل عامة (بلا مصادقة).
 * منقول من _legacy_app/api/contact/route.ts:
 *   • تحديد المعدل: 3 رسائل/ساعة/IP (كان checkContactRateLimit القديم
 *     3/ساعة/IP — نفس الأرقام عبر rateLimit العام في src/lib/rate-limiter).
 *   • حد حجم الجسم 10KB (كان readValidatedBody القديم — نسخة مضغوطة
 *     عبر فحص content-length هنا لأن الدالة غير منقولة إلى lib الجديد).
 *   • التخزين كإشعار Notification لمدير النظام الأول (أفضل جهد —
 *     عند غياب أي مدير يبقى الرد ناجحاً كما في القديم).
 */

/** أقصى حجم لجسم الطلب (بالبايت) — نفس حد النسخة القديمة */
const CONTACT_MAX_BYTES = 10_000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  try {
    // ── تحديد المعدل: 3 محاولات / ساعة / IP ──
    const clientIp = getClientIp(req);
    const rateCheck = await rateLimit(`contact:${clientIp}`, 3, 60 * 60 * 1000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "محاولات كثيرة — حاول بعد قليل" },
        { status: 429 }
      );
    }

    // ── حد حجم الجسم 10KB ──
    const declaredLength = req.headers.get("content-length");
    if (declaredLength) {
      const n = Number.parseInt(declaredLength, 10);
      if (Number.isFinite(n) && n > CONTACT_MAX_BYTES) {
        return NextResponse.json({ error: "بيانات كبيرة جداً" }, { status: 413 });
      }
    }

    const body =
      (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const name = body && typeof body.name === "string" ? body.name.trim() : "";
    const email = body && typeof body.email === "string" ? body.email.trim() : "";
    const subject =
      body && typeof body.subject === "string" ? body.subject.trim() : "";
    const message =
      body && typeof body.message === "string" ? body.message.trim() : "";

    // ── التحقق العربي ──
    if (!name || !email || !message) {
      return NextResponse.json(
        { error: "يرجى ملء جميع الحقول المطلوبة" },
        { status: 400 }
      );
    }
    if (!EMAIL_RE.test(email)) {
      return NextResponse.json(
        { error: "يرجى إدخال بريد إلكتروني صحيح" },
        { status: 400 }
      );
    }
    if (
      name.length > 100 ||
      email.length > 200 ||
      subject.length > 200 ||
      message.length > 5000
    ) {
      return NextResponse.json(
        { error: "أحد الحقول أطول من المسموح" },
        { status: 400 }
      );
    }

    // ── التخزين: إشعار لمدير النظام الأول (أفضل جهد) ──
    try {
      const adminUser = await db.user.findFirst({
        where: { role: "admin" },
        select: { id: true },
      });

      if (adminUser) {
        await db.notification.create({
          data: {
            userId: adminUser.id,
            type: "contact",
            title: subject || `رسالة تواصل من ${name}`,
            message: `الاسم: ${name}\nالبريد: ${email}\n${
              subject ? `الموضوع: ${subject}\n` : ""
            }\nالرسالة: ${message}`,
          },
        });
      }
    } catch {
      // إنشاء الإشعار أفضل جهد — لا يعرقل الرد الناجح
    }

    return NextResponse.json({ message: "تم إرسال رسالتك بنجاح" }, { status: 201 });
  } catch (e) {
    logger.error("api/api/contact", "contact POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء إرسال رسالتك" },
      { status: 500 }
    );
  }
}
