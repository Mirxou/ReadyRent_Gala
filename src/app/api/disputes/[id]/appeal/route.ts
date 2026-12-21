import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";

// ═══════════════════════════════════════════════════════════════
// POST /api/disputes/[id]/appeal — الطعن في حكم نزاع
// منقول من donor حرفياً مع تكييف واحد موثّق:
//   • الجسم { reason, description? } — القديم اشترط السبب والوصف معاً؛
//     هنا السبب مطلوب والوصف اختياري (نص الطعن يدمجهما).
//   • دلالات الطعن حسب المخطط (مصدر الحقيقة): لا أعمدة استئناف مستقلة —
//     الطعن يُمثَّل برسالة نوع "appeal" من صاحب النزاع + الحالة → "appealed"
//     (قيمة مدعومة في تعليق enum حالة النزاع) + رسالة نظام بتغيّر الحالة.
//   • الحالات القابلة للطعن: resolved | closed (حرفي القديم).
// ═══════════════════════════════════════════════════════════════

const APPEALABLE_STATUSES = ["resolved", "closed"];
const MAX_REASON = 500;
const MAX_DESCRIPTION = 2000;

/** POST — صاحب النزاع فقط، بعد الفصل أو الإغلاق. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { id } = await params;

    const dispute = await db.dispute.findUnique({ where: { id } });
    if (!dispute) {
      return NextResponse.json({ error: "النزاع غير موجود" }, { status: 404 });
    }

    // الطعن حق صاحب النزاع وحده — حرفي القديم
    if (dispute.userId !== user.id) {
      return NextResponse.json(
        { error: "فقط صاحب النزاع يمكنه تقديم طعن" },
        { status: 403 }
      );
    }

    if (!APPEALABLE_STATUSES.includes(dispute.status)) {
      return NextResponse.json(
        { error: `لا يمكن الطعن في نزاع بحالة «${dispute.status}»` },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    const reason =
      typeof body?.reason === "string" ? body.reason.trim().slice(0, MAX_REASON) : "";
    const description =
      typeof body?.description === "string"
        ? body.description.trim().slice(0, MAX_DESCRIPTION)
        : "";

    if (!reason) {
      return NextResponse.json(
        { error: "سبب الطعن مطلوب" },
        { status: 400 }
      );
    }

    const previousStatus = dispute.status;

    // رسالة الطعن (نوع appeal) + إعادة فتح الملف بحالة appealed
    const appealMessage = await db.disputeMessage.create({
      data: {
        disputeId: id,
        senderId: user.id,
        type: "appeal",
        message: `طعن — السبب: ${reason}\n${description}`,
      },
    });
    const updated = await db.dispute.update({
      where: { id },
      data: { status: "appealed" },
    });
    await db.disputeMessage.create({
      data: {
        disputeId: id,
        type: "system",
        message: `تم تغيير حالة النزاع من "${previousStatus}" إلى "appealed"`,
      },
    });

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "system",
          title: "تم تقديم الطعن بنجاح",
          message: `تم تقديم طعنك على النزاع${dispute.title ? ` «${dispute.title}»` : ""} وسيتم مراجعته من جديد`,
        },
      })
      .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));

    return NextResponse.json(
      {
        appeal: {
          messageId: appealMessage.id,
          previousStatus,
          newStatus: updated.status,
          reason,
        },
        dispute: {
          id,
          status: updated.status,
        },
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/disputes/[id]/appeal", "dispute appeal error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تقديم الطعن — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
