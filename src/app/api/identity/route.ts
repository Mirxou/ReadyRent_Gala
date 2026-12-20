import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { recomputeTrustScore } from "@/lib/trust-score";

/** استخراج ملاحظات الفحص الذكي من aiAnalysis (JSON نصي). */
function parseAiFindings(aiAnalysis: string | null): string[] {
  if (!aiAnalysis) return [];
  try {
    const parsed = JSON.parse(aiAnalysis);
    if (parsed?.kind === "vlm_analysis" && Array.isArray(parsed.findings)) {
      return parsed.findings
        .filter((f: unknown): f is string => typeof f === "string")
        .slice(0, 3);
    }
    return [];
  } catch {
    return [];
  }
}

/** GET /api/identity — حالة التوثيق + مجتمع التزكية */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);

    const [verification, members, communityQueue] = await Promise.all([
      user
        ? db.identityVerification.findUnique({
            where: { userId: user.id },
          })
        : Promise.resolve(null),
      db.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          username: true,
          firstName: true,
          lastName: true,
          trustScore: true,
          isVerified: true,
          role: true,
        },
        orderBy: { trustScore: "desc" },
        take: 20,
      }),
      db.identityVerification.findMany({
        // لا يصوّت العضو على طلب توثيقه هو
        where: {
          status: "community_review",
          ...(user ? { userId: { not: user.id } } : {}),
        },
        include: {
          user: {
            select: { id: true, username: true, firstName: true, lastName: true },
          },
        },
        take: 10,
      }),
    ]);

    // تزكيات المستخدم الحالي (المرسلة)
    let myVouchIds: string[] = [];
    if (user) {
      const vouches = await db.socialVouch.findMany({
        where: { senderId: user.id },
        select: { receiverId: true },
      });
      myVouchIds = vouches.map((v) => v.receiverId);
    }

    return NextResponse.json({
      authenticated: !!user,
      me: user
        ? {
            id: user.id,
            username: user.username,
            firstName: user.firstName,
            trustScore: user.trustScore,
            isVerified: user.isVerified,
            is2FaEnabled: user.is2FaEnabled,
          }
        : null,
      verification: verification
        ? {
            status: verification.status,
            aiScore: verification.aiScore,
            approvalCount: verification.approvalCount,
            requiredApprovals: verification.requiredApprovals,
            createdAt: verification.createdAt.toISOString(),
            // فحص VLM (عند وجوده) — ملاحظات عربية قابلة للعرض
            aiFindings: parseAiFindings(verification.aiAnalysis),
            rejectionReason: verification.rejectionReason,
          }
        : null,
      members: members.map((m) => ({
        id: m.id,
        name: m.username || m.firstName || "عضو سيادي",
        trustScore: m.trustScore,
        isVerified: m.isVerified,
        role: m.role,
        vouchedByMe: myVouchIds.includes(m.id),
      })),
      communityQueue: communityQueue.map((q) => ({
        id: q.id,
        applicantName:
          q.user?.username || q.user?.firstName || "متنمّي التوثيق",
        aiScore: q.aiScore,
        approvalCount: q.approvalCount,
        requiredApprovals: q.requiredApprovals,
      })),
    });
  } catch (e) {
    console.error("identity error:", e);
    return NextResponse.json(
      { error: "تعذّر تحميل بيانات الهوية — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST /api/identity — actions: vouch | vote */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const action = body?.action;

    // تزكية عضو آخر (بوابة: نقاط الثقة)
    if (action === "vouch") {
      const targetId = typeof body.targetId === "string" ? body.targetId : "";
      if (!targetId || targetId === user.id) {
        return NextResponse.json(
          { error: "عضو التزكية غير صالح" },
          { status: 400 }
        );
      }
      const existing = await db.socialVouch.findUnique({
        where: { senderId_receiverId: { senderId: user.id, receiverId: targetId } },
      });
      if (existing) {
        return NextResponse.json(
          { error: "سبق أن وكّدت هذا العضو" },
          { status: 409 }
        );
      }
      await db.socialVouch.create({
        data: { senderId: user.id, receiverId: targetId },
      });
      // إعادة اشتقاق درجة الثقة المتزكّى (خوارزمية حتمية — لا زيادات يدوية)
      const newScore = await recomputeTrustScore(targetId);
      return NextResponse.json({ ok: true, trustScore: newScore });
    }

    // تصويت موثّق على طلب توثيق في قائمة المراجعة المجتمعية
    if (action === "vote") {
      const verificationId =
        typeof body.verificationId === "string" ? body.verificationId : "";
      const vote = body.vote === "approve" ? "approve" : "reject";
      if (!verificationId) {
        return NextResponse.json(
          { error: "طلب التصويت غير صالح" },
          { status: 400 }
        );
      }
      if (!user.isVerified) {
        return NextResponse.json(
          { error: "التصويت متاح للأعضاء الموثّقين فقط" },
          { status: 403 }
        );
      }
      const verification = await db.identityVerification.findUnique({
        where: { id: verificationId },
      });
      if (!verification || verification.status !== "community_review") {
        return NextResponse.json(
          { error: "طلب التوثيق غير متاح للتصويت" },
          { status: 404 }
        );
      }
      const existingVote = await db.verificationVote.findUnique({
        where: {
          verificationId_voterId: { verificationId, voterId: user.id },
        },
      });
      if (existingVote) {
        return NextResponse.json(
          { error: "سبق أن صوّتّ على هذا الطلب" },
          { status: 409 }
        );
      }
      await db.verificationVote.create({
        data: { verificationId, voterId: user.id, vote },
      });
      const approvalCount = verification.approvalCount + (vote === "approve" ? 1 : 0);
      const rejectionCount = verification.rejectionCount + (vote === "reject" ? 1 : 0);
      let status = verification.status;
      if (approvalCount >= verification.requiredApprovals) {
        status = "verified";
        await db.user.update({
          where: { id: verification.userId },
          data: { isVerified: true },
        });
        // التوثيق مكوّن في الخوارزمية — إعادة الاشتقاق بعد تفعيله
        await recomputeTrustScore(verification.userId);
      } else if (rejectionCount >= 3) {
        status = "rejected";
      }
      await db.identityVerification.update({
        where: { id: verificationId },
        data: { approvalCount, rejectionCount, status },
      });
      return NextResponse.json({ ok: true, status }, { status: 201 });
    }

    return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  } catch (e) {
    console.error("identity action error:", e);
    return NextResponse.json(
      { error: "تعذّر تنفيذ الإجراء — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
