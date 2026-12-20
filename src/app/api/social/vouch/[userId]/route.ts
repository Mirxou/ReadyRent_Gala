import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limiter";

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

const MAX_RECEIVED_VOUCHES = 20; // سقف القديم
const TRUST_PER_VOUCH = 3; // نفس أثر تزكية api/identity
const MAX_TRUST = 100;

/** GET — حالة تزكيتي لمستهدف ما (بلا جلسة: false كما في القديم). */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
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
    console.error("social vouch status error:", e);
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب حالة التزكية — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST — إنشاء تزكية لـ userId (كل الحرّاس التاريخية). */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }

    // محدد المعدل الجديد: 10 تزكيات/ساعة/مستخدم
    const rateCheck = await rateLimit(
      `social-vouch:${user.id}`,
      10,
      60 * 60 * 1000
    );
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "لقد تجاوزت حد التزكيات (10 في الساعة). حاول لاحقاً." },
        { status: 429 }
      );
    }

    // المُشهِد يجب أن يكون موثقاً (حرّ القديم الأول)
    if (!user.isVerified) {
      return NextResponse.json(
        { error: "يجب أن تكون موثقاً للتصويت لصالح مستخدم آخر" },
        { status: 403 }
      );
    }

    const { userId: receiverId } = await params;
    if (!receiverId) {
      return NextResponse.json(
        { error: "معرف المستخدم مطلوب" },
        { status: 400 }
      );
    }

    // لا تزكية للنفس (حرّ القديم)
    if (user.id === receiverId) {
      return NextResponse.json(
        { error: "لا يمكنك التصويت لصالح نفسك" },
        { status: 400 }
      );
    }

    // المستلم موجود؟ (نأخذ نقاط ثقته الحالية لأثر الكارما لاحقاً)
    const recipient = await db.user.findUnique({
      where: { id: receiverId },
      select: { id: true, trustScore: true },
    });
    if (!recipient) {
      return NextResponse.json(
        { error: "المستخدم المستلم غير موجود" },
        { status: 404 }
      );
    }

    // سقف 20 تزكية مستلمة (حرّ القديم)
    const existingVouchCount = await db.socialVouch.count({
      where: { receiverId },
    });
    if (existingVouchCount >= MAX_RECEIVED_VOUCHES) {
      return NextResponse.json(
        { error: "وصل هذا المستخدم إلى الحد الأقصى من التوصيات" },
        { status: 400 }
      );
    }

    // لا تكرار (القيد الفريد @@unique([senderId, receiverId]) يحتاط للسباق)
    const existingVouch = await db.socialVouch.findUnique({
      where: {
        senderId_receiverId: {
          senderId: user.id,
          receiverId: receiverId,
        },
      },
      select: { id: true },
    });
    if (existingVouch) {
      return NextResponse.json(
        { error: "لقد قمت بالتصويت لصالح هذا المستخدم مسبقاً" },
        { status: 409 }
      );
    }

    await db.socialVouch.create({
      data: {
        senderId: user.id,
        receiverId: receiverId,
      },
    });

    // أثر الكارما: +3 نقاط للمتزكّى بسقف 100 — fire-and-forget مع تسجيل
    // (إصلاح P1 من القديم: لا ابتلاع صامت — السباق يُسجَّل في الكونسول)
    void db.user
      .update({
        where: { id: receiverId },
        data: {
          trustScore: Math.min(
            MAX_TRUST,
            recipient.trustScore + TRUST_PER_VOUCH
          ),
        },
      })
      .catch((e: unknown) => {
        console.error(
          `social vouch: failed trust effect for user ${receiverId} after vouch from ${user.id}`,
          e
        );
      });

    return NextResponse.json({
      ok: true,
      vouchCount: existingVouchCount + 1,
    }, { status: 201 });
  } catch (e) {
    // سباق التكرار: القيد الفريد يرمي P2002 — نعيد رسالة القديم
    if ((e as { code?: string })?.code === "P2002") {
      return NextResponse.json(
        { error: "لقد قمت بالتصويت لصالح هذا المستخدم مسبقاً" },
        { status: 409 }
      );
    }
    console.error("social vouch error:", e);
    return NextResponse.json(
      { error: "حدث خطأ أثناء التصويت، يرجى المحاولة مرة أخرى" },
      { status: 500 }
    );
  }
}
