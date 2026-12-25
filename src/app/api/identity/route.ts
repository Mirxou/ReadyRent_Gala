import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { requireSession } from "@/lib/auth-gate";
import { createVouch } from "@/lib/vouch";
import { recomputeTrustScore } from "@/lib/trust-score";
import { checkVerificationVoteRateLimit } from "@/lib/rate-limiter";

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

// جلسة اختيارية (مسار عام) — خارج البوابة الإلزامية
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

    // تزكيات المستخدم الحالي (المرسلة) + علم 2FA (خارج الإسقاط الصادق للجلسة)
    let myVouchIds: string[] = [];
    let is2FaEnabled: boolean | null = null;
    if (user) {
      const [vouches, meRow] = await Promise.all([
        db.socialVouch.findMany({
          where: { senderId: user.id },
          select: { receiverId: true },
        }),
        db.user.findUnique({ where: { id: user.id }, select: { is2FaEnabled: true } }),
      ]);
      myVouchIds = vouches.map((v) => v.receiverId);
      is2FaEnabled = meRow?.is2FaEnabled ?? null;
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
            is2FaEnabled: is2FaEnabled ?? false,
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
    logger.error("api/identity", "identity error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل بيانات الهوية — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST /api/identity — actions: vouch | vote */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const body = await req.json().catch(() => null);
    const action = body?.action;

    // تزكية عضو آخر — نفس نواة /api/social/vouch (حرّاس وأثر موحّدون)
    if (action === "vouch") {
      const targetId = typeof body.targetId === "string" ? body.targetId : "";
      if (!targetId) {
        return NextResponse.json(
          { error: "عضو التزكية غير صالح" },
          { status: 400 }
        );
      }
      const outcome = await createVouch(user.id, user.isVerified, targetId);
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
    }

    // تصويت موثّق على طلب توثيق في قائمة المراجعة المجتمعية
    if (action === "vote") {
      const rateCheck = await checkVerificationVoteRateLimit(user.id);
      if (!rateCheck.allowed) {
        return NextResponse.json(
          { error: "لقد تجاوزت حد التصويت المجتمعي (30 في الدقيقة). حاول لاحقاً." },
          { status: 429 }
        );
      }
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
    logger.error("api/identity", "identity action error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر تنفيذ الإجراء — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
