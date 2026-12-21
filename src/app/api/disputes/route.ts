import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { requireSession } from "@/lib/auth-gate";
import { DISPUTE_STATUS_LABELS_AR as STATUS_LABELS } from "@/lib/status-labels";

const CLAIM_LABELS: Record<string, string> = {
  damage: "تلف في المنتج",
  non_delivery: "عدم التسليم",
  quality: "جودة دون الوصف",
  general: "نزاع عام",
};


// جلسة اختيارية (مسار عام) — خارج البوابة الإلزامية
/** GET /api/disputes — نزاعاتي (إن سُجّلت) + سجل العدالة العام (المحسومة) */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);

    const [mine, ledger] = await Promise.all([
      user
        ? db.dispute.findMany({
            where: { userId: user.id },
            orderBy: { createdAt: "desc" },
            include: {
              messages: { orderBy: { createdAt: "asc" } },
              booking: true,
            },
          })
        : Promise.resolve([]),
      db.dispute.findMany({
        where: { status: "resolved" },
        orderBy: { updatedAt: "desc" },
        take: 6,
      }),
    ]);

    return NextResponse.json({
      mine: mine.map((d) => ({
        id: d.id,
        title: d.title,
        description: d.description,
        claimType: d.claimType ?? "general",
        claimLabel: CLAIM_LABELS[d.claimType ?? "general"] ?? CLAIM_LABELS.general,
        status: d.status,
        statusLabel: STATUS_LABELS[d.status] ?? d.status,
        claimedAmount: d.claimedAmount,
        bookingRef: d.booking?.id ?? null,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
        messages: d.messages.map((m) => ({
          id: m.id,
          type: m.type,
          message: m.message,
          createdAt: m.createdAt.toISOString(),
          isMine: m.senderId === user?.id,
        })),
      })),
      // السجل العام — هويات مجهلة (شفافية المجتمع)
      ledger: ledger.map((d) => ({
        id: d.id,
        claimLabel: CLAIM_LABELS[d.claimType ?? "general"] ?? CLAIM_LABELS.general,
        description: d.description,
        claimedAmount: d.claimedAmount,
        resolvedAt: d.updatedAt.toISOString(),
        verdict: "settled",
      })),
    });
  } catch (e) {
    logger.error("api/disputes", "disputes error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل ملفات العدالة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST /api/disputes — فتح نزاع جديد ضد حجز معيّن */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const body = await req.json().catch(() => null);
    const bookingId = typeof body?.bookingId === "string" ? body.bookingId : "";
    const title = (typeof body?.title === "string" ? body.title : "").trim();
    const description =
      (typeof body?.description === "string" ? body.description : "").trim();
    const claimType = ["damage", "non_delivery", "quality", "general"].includes(
      body?.claimType
    )
      ? body.claimType
      : "general";

    if (!bookingId || !title) {
      return NextResponse.json(
        { error: "الحجز وعنوان النزاع مطلوبان" },
        { status: 400 }
      );
    }

    const booking = await db.booking.findFirst({
      where: { id: bookingId, userId: user.id },
    });
    if (!booking) {
      return NextResponse.json(
        { error: "لم يُعثر على الحجز المطلوب ضمن حجوزاتك" },
        { status: 404 }
      );
    }

    const dispute = await db.dispute.create({
      data: {
        userId: user.id,
        bookingId,
        title,
        description: description || null,
        claimType,
        status: "filed",
        claimedAmount: booking.totalPrice,
      },
    });

    await db.disputeMessage.create({
      data: {
        disputeId: dispute.id,
        senderId: user.id,
        type: "system",
        message: "تم فتح ملف النزاع وإشعار الطرفين — قيد المراجعة السيادية.",
      },
    });
    if (description) {
      await db.disputeMessage.create({
        data: {
          disputeId: dispute.id,
          senderId: user.id,
          type: "message",
          message: description,
        },
      });
    }

    return NextResponse.json(
      {
        dispute: {
          id: dispute.id,
          title: dispute.title,
          status: dispute.status,
        },
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/disputes", "dispute create error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر فتح ملف النزاع — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
