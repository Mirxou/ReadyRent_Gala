import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { checkProfileExportRateLimit } from "@/lib/rate-limiter";

/**
 * ═══════════════════════════════════════════════════════════════
 * F4 (Phase F) — GET /api/auth/profile/export — تصدير البيانات الشخصية
 * حق المستخدم في النقل (القانون 18-07 — حماية الأشخاص الطبيعيين
 * في مجال معالجة البيانات الشخصية): مصفوفة منظمة لبيانات صاحبها
 * نفسه، مصادقة إلزامية + حد معدل (5/ساعة/مستخدم — تصدير ثقيل).
 *
 * الحدود الصادقة:
 *   • بيانات صاحب الجلسة حصراً — لا مسار تصدير لحساب غيره.
 *   • passwordHash مستبعَد دائماً — بيانات مصادقة لا تُصدَّر.
 *
 * المحتوى: الملف الشخصي + الحجوزات + حركات المحفظة + العقود (عبر
 * حجز المستخدم) + النزاعات + المراجعات + الإشعارات — كلها بآخر
 * سقف معقول (200 لكل جدول، الأحدث أولاً) لتظل الاستجابة عملية.
 * ═══════════════════════════════════════════════════════════════
 */

const EXPORT_TAKE = 200;

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export async function GET(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const rl = await checkProfileExportRateLimit(user.id);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "طلبات تصدير كثيرة — حاول بعد ساعة" },
        { status: 429 }
      );
    }

    // قراءة متوازية لكل الجداول — مصفوفة واحدة منظمة لمالكها فقط
    const [
      profile,
      bookings,
      transactions,
      contracts,
      disputes,
      reviews,
      notifications,
    ] = await Promise.all([
      db.user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          email: true,
          username: true,
          firstName: true,
          lastName: true,
          phone: true,
          role: true,
          trustScore: true,
          walletBalance: true,
          isVerified: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      db.booking.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: EXPORT_TAKE,
      }),
      db.transaction.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: EXPORT_TAKE,
      }),
      db.contract.findMany({
        where: { booking: { userId: user.id } },
        orderBy: { createdAt: "desc" },
        take: EXPORT_TAKE,
      }),
      db.dispute.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: EXPORT_TAKE,
      }),
      db.review.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: EXPORT_TAKE,
      }),
      db.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: EXPORT_TAKE,
      }),
    ]);

    if (!profile) {
      // جلسة صالحة بلا مستخدم؟ — حالة شاذة أمنية: رفض صادق
      return NextResponse.json({ error: "المستخدم غير موجود" }, { status: 404 });
    }

    const payload = {
      exportedAt: new Date().toISOString(),
      law: "القانون 18-07 — حق النقل إلى ملفات آلية",
      profile: {
        ...profile,
        createdAt: profile.createdAt.toISOString(),
        updatedAt: profile.updatedAt.toISOString(),
      },
      bookings: bookings.map((b) => ({
        id: b.id,
        productName: b.productName,
        startDate: b.startDate,
        endDate: b.endDate,
        totalPrice: b.totalPrice,
        status: b.status,
        escrowStatus: b.escrowStatus,
        quantity: b.quantity,
        feePayer: b.feePayer,
        recurrence: b.recurrence,
        createdAt: iso(b.createdAt),
      })),
      transactions: transactions.map((t) => ({
        id: t.id,
        type: t.type,
        amount: t.amount,
        referenceId: t.referenceId,
        note: t.note,
        createdAt: iso(t.createdAt),
      })),
      contracts: contracts.map((c) => ({
        id: c.id,
        bookingId: c.bookingId,
        status: c.status,
        contractHash: c.contractHash,
        signedAt: iso(c.signedAt),
        createdAt: iso(c.createdAt),
      })),
      disputes: disputes.map((d) => ({
        id: d.id,
        title: d.title,
        claimType: d.claimType,
        status: d.status,
        priority: d.priority,
        claimedAmount: d.claimedAmount,
        createdAt: iso(d.createdAt),
        updatedAt: iso(d.updatedAt),
      })),
      reviews: reviews.map((r) => ({
        id: r.id,
        productId: r.productId,
        rating: r.rating,
        comment: r.comment,
        createdAt: iso(r.createdAt),
      })),
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: n.isRead,
        createdAt: iso(n.createdAt),
      })),
    };

    // تنزيل ملف — التسمية تحمل المستخدم والتاريخ (مصدر صادق للتدقيق)
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="standard-data-export-${user.id}-${date}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    logger.error("api/auth/profile/export", "profile export error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تصدير بياناتك — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
