import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { requireSession } from "@/lib/auth-gate";
import { createVouch } from "@/lib/vouch";

// ═══════════════════════════════════════════════════════════════
// /api/social/vouch/[userId] — التزكية الاجتماعية
// POST — إنشاء تزكية (منقول من donor api/social/vouch/[userId])
// GET  — هل وكّدتُ هذا المستخدم مسبقاً؟
// حرّاس القديم منقولون كافة (بالترتيب نفسه) مع تكييفات موثّقة:
//   • محدد معدل جديد: 10 تزكيات/ساعة/مستخدم عبر @/lib/rate-limiter
//     (القديم لم يكن يحدّ هذا المسار صراحةً — سقف الـ20 المستلمة
//     كان حدّه الوحيد؛ أُضيف المحدّد كما اقتضت التعليمات).
//   • أثر الكارما: recalcAndSyncTrustScore مفقود من التطبيق الجديد
//     والمانح معاً — البديل المتّسق مع قواعد هذا التطبيق
//     (انظر api/identity): +3 نقاط ثقة للمتزكّى، بسقف 100،
//     fire-and-forget مع تسجيل الخطأ (إصلاح P1 من القديم:
//     لا ابتلاع صامت للأخطاء).
//   • سباق التكرار يُحتاط له عبر التقاط P2002 في الـcatch.
// ═══════════════════════════════════════════════════════════════


/** GET — حالة تزكيتي لمستهدف ما (بلا جلسة: false كما في القديم). */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    // جلسة اختيارية (مسار عام) — خارج البوابة الإلزامية
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ vouched: false });
    }

    const { userId: targetUserId } = await params;
    if (!targetUserId) {
      return NextResponse.json(
        { error: "معرف المستخدم مطلوب" },
        { status: 400 }
      );
    }

    const existing = await db.socialVouch.findUnique({
      where: {
        senderId_receiverId: {
          senderId: user.id,
          receiverId: targetUserId,
        },
      },
      select: { id: true },
    });

    return NextResponse.json({ vouched: !!existing });
  } catch (e) {
    logger.error("api/social/vouch/[userId]", "social vouch status error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب حالة التزكية — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST — إنشاء تزكية لـ userId — حرّاس موحّدة عبر lib/vouch (نواة واحدة للسطحين). */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { userId: receiverId } = await params;
    if (!receiverId) {
      return NextResponse.json({ error: "معرف المستخدم مطلوب" }, { status: 400 });
    }
    const outcome = await createVouch(user.id, user.isVerified, receiverId);
    if (!outcome.ok) {
      return NextResponse.json(
        { error: outcome.error },
        { status: outcome.status }
      );
    }
    return NextResponse.json(
      { ok: true, trustScore: outcome.trustScore, vouchCount: outcome.vouchCount },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/social/vouch/[userId]", "social vouch error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء التصويت، يرجى المحاولة مرة أخرى" },
      { status: 500 }
    );
  }
}
