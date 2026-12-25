import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { optionalSession } from "@/lib/auth-gate";

// ═══════════════════════════════════════════════════════════════
// GET /api/social/feed — نبض المجتمع: آخر التزكيات (عام)
// منقول من donor (api/social/feed) مع تكييفين موثّقين:
//   • الخلاصة عامة الآن (القديم كان يوجب الجلسة) — لكنها تحمل
//     سياق الجلسة إن وُجدت: me + vouchedByMe كي تُعرض أزرار
//     "اشهد لهذا المستخدم" بحالة صحيحة في الواجهة.
//   • غلاف الاستجابة success/dignity_preserved أُسقط لصالح
//     الصيغة المسطّحة المعتمدة في مسارات التطبيق الجديد،
//     والأخطاء تُعاد كـ { error }.
// ملاحظة مخطط: SocialVouch لا يحمل عمود "سبب التزكية" (reason)
// في prisma/schema.prisma — فلا تُرسَل أسباب؛ يُعرض نص الفعل
// التاريخي "ضَمِن لـ…" كما في القديم.
// ═══════════════════════════════════════════════════════════════

const displayName = (u: {
  username: string | null;
  firstName: string | null;
  lastName: string | null;
} | null) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim() ||
  u?.username ||
  "عضو سيادي";

const PARTY_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  username: true,
  trustScore: true,
  isVerified: true,
} as const;

/** GET — آخر 20 تزكية مع سياق الثقة للأطراف (+ سياق جلستي اختياري). */
export async function GET(req: NextRequest) {
  try {
    // جلسة اختيارية عبر البوابة — انقطاع القاعدة 503 صادق (لا ضيف وهمي)
    // الجلسة اختيارية: الخلاصة عامة، والسياق يحسّن أزرار التزكية فقط
    const gate = await optionalSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const vouches = await db.socialVouch.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      include: {
        sender: { select: PARTY_SELECT },
        receiver: { select: PARTY_SELECT },
      },
    });

    // من وكّدتهم أنا مسبقاً؟ (لأزرار التزكية في الواجهة)
    let vouchedByMe: string[] = [];
    if (user) {
      const mine = await db.socialVouch.findMany({
        where: { senderId: user.id },
        select: { receiverId: true },
      });
      vouchedByMe = mine.map((v) => v.receiverId);
    }

    return NextResponse.json({
      me: user ? { id: user.id, isVerified: user.isVerified } : null,
      vouchedByMe,
      vouches: vouches.map((v) => {
        const senderName = displayName(v.sender);
        const receiverName = displayName(v.receiver);
        return {
          id: v.id,
          createdAt: v.createdAt.toISOString(),
          userName: senderName,
          action: `ضَمِن لـ${receiverName}`,
          type: "vouch",
          sender: {
            id: v.sender.id,
            name: senderName,
            username: v.sender.username,
            trustScore: v.sender.trustScore,
            isVerified: v.sender.isVerified,
          },
          receiver: {
            id: v.receiver.id,
            name: receiverName,
            username: v.receiver.username,
            trustScore: v.receiver.trustScore,
            isVerified: v.receiver.isVerified,
          },
        };
      }),
    });
  } catch (e) {
    logger.error("api/social/feed", "social feed error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل نبض المجتمع — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
