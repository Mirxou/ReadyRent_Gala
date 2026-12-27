import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { checkVerificationSubmitRateLimit } from "@/lib/rate-limiter";
import {
  analyzeIdPhoto,
  statusFromVerdict,
  type KycAnalysis,
} from "@/lib/kyc/vlm";
import {
  verifyImageDocument, sanitizeImageDataUrl,
  ALLOWED_MIME_PREFIXES, MAX_DATA_URL_LENGTH,
  hammingDistanceHex,
  PHASH_NEAR_THRESHOLD,
} from "@/lib/kyc/upload-guard";

// ═══════════════════════════════════════════════════════════════
// POST /api/identity/submit — تقديم طلب توثيق هوية (صورة وجه)
// تفعيل VLM (13-GLOBAL-APPS §9 بند 6 — درس HURR/Airbnb «توثيق
// قبل الإعارة»): الصورة تُفحص آليًا بنموذج الرؤية glm-4.6v فور
// التقديم:
//   • pass (≥70) → community_review مباشرة (مسار سريع للتصويت)
//   • fail (≤40) → ai_rejected بأسباب — إعادة التقديم متاحة
//   • ما بينهما/فشل VLM → pending (مراجعة يدوية/مجتمعية كما سابقًا)
// الصورة تُخزَّن data URL base64 (بديل Cloudinary المحلي)، aiAnalysis
// يحمل JSON {kind:"vlm_analysis", score, verdict, findings}، والملاحظات
// الاختيارية تُدمج في الحقل نفسه.
// ═══════════════════════════════════════════════════════════════

const MAX_NOTES = 500;

// ═══════════════════════════════════════════════════════════════
// DELETE /api/identity/submit — تحيين الطلب: سحب طلب التوثيق الجاري
// (إعادة رفع وثائق أفضل). محجوب بعد التوثيق النهائي (verified) —
// إزالة سجل verified لا تنقص isVerified فتخلق فجوة ثقة زائفة.
// ═══════════════════════════════════════════════════════════════
export async function DELETE(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const existing = await db.identityVerification.findUnique({
      where: { userId: user.id },
      select: { id: true, status: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "لا يوجد طلب توثيق لسحبه" },
        { status: 404 }
      );
    }
    if (existing.status === "verified") {
      return NextResponse.json(
        { error: "هويتك موثّقة بالفعل — لا حاجة للتحيين" },
        { status: 409 }
      );
    }

    // حذف الأصوات أولًا ثم الطلب — منع أيتام صوتية (votes بلا verification)
    await db.verificationVote
      .deleteMany({ where: { verificationId: existing.id } })
      .catch(bestEffort("cleanup", "best-effort cleanup delete failed"));
    await db.identityVerification
      .delete({ where: { id: existing.id } })
      .catch(bestEffort("cleanup", "best-effort cleanup delete failed"));

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "trust",
          title: "تم سحب طلب التوثيق",
          message:
            "سحبت طلب التوثيق السابق بناءً على طلبك — يمكنك تقديم طلب جديد بوثائق محسّنة في أي وقت.",
        },
      })
      .catch(bestEffort("side-effect", "best-effort state update failed"));

    return NextResponse.json({ ok: true, withdrawn: true });
  } catch (e) {
    logger.error("api/identity/submit", "identity withdraw error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر سحب طلب التوثيق — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST — مستخدم مسجّل + حد 3 طلبات/ساعة (حماية نمو قاعدة البيانات). */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const rateCheck = await checkVerificationSubmitRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error:
            "لقد تجاوزت حد تقديم طلبات التوثيق (3 في الساعة). حاول لاحقاً.",
        },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const photoDataUrl =
      typeof body?.photoDataUrl === "string" ? body.photoDataUrl : "";
    const notes =
      typeof body?.notes === "string" ? body.notes.trim().slice(0, MAX_NOTES) : "";

    if (!photoDataUrl) {
      return NextResponse.json(
        { error: "صورة الوجه مطلوبة" },
        { status: 400 }
      );
    }
    if (!photoDataUrl.startsWith("data:image/")) {
      return NextResponse.json(
        { error: "صيغة الصورة غير صالحة — يجب أن تكون data:image/" },
        { status: 400 }
      );
    }
    // SVG محجوب صراحةً — قد يحتوي سكربتات مضمّنة (خطر XSS مخزّن)
    if (!ALLOWED_MIME_PREFIXES.some((p) => photoDataUrl.startsWith(p))) {
      return NextResponse.json(
        {
          error: "صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WebP أو GIF",
        },
        { status: 400 }
      );
    }
    if (photoDataUrl.length > MAX_DATA_URL_LENGTH) {
      return NextResponse.json(
        { error: "حجم الصورة يتجاوز الحد الأقصى (5 ميجابايت تقريباً)" },
        { status: 413 }
      );
    }

    // ── حارس الرفع (v8-D OWASP File Upload Cheat Sheet) ──
    // فك ترميز فعلي عبر sharp: magic bytes + مطابقة الصيغة المُعلنة
    // (منع polyglot) + حد pixel-bomb + بصمة إدراكية للتكرار — البادئة
    // النصية وحدها قابلة للتزوير ولا تكفي معيارياً.
    const guard = await verifyImageDocument(photoDataUrl, ALLOWED_MIME_PREFIXES);
    if (!guard.ok) {
      return NextResponse.json(
        { error: guard.reason ?? "الصورة غير صالحة" },
        { status: 400 }
      );
    }

    // ── F1 (Phase F): إزالة EXIF/GPS قبل التخزين ──
    // النسخة النظيفة المعاد ترميزها هي ما يُفحص بالرؤية ويُخزَّن —
    // الأصل المُحمّل لا يلمس قاعدة البيانات أبداً (خصوصية 18-07:
    // الإحداثيات الجغرافية والبصمة الرقمية للكاميرا بيانات شخصية).
    const sanitized = await sanitizeImageDataUrl(photoDataUrl, ALLOWED_MIME_PREFIXES);
    if (!sanitized.ok) {
      return NextResponse.json(
        { error: sanitized.reason },
        { status: 400 }
      );
    }
    const cleanPhoto = sanitized.dataUrl;

    // رفض وجود طلب جارٍ (منطق القديم) — وإتاحة إعادة التقديم بعد رفض
    const existing = await db.identityVerification.findUnique({
      where: { userId: user.id },
    });
    if (
      existing &&
      existing.status !== "rejected" &&
      existing.status !== "ai_rejected"
    ) {
      return NextResponse.json(
        { error: "لديك طلب تحقق قيد المراجعة بالفعل" },
        { status: 409 }
      );
    }
    if (existing) {
      // طلب سابق مرفوض — يُحذف مع أصواته للسماح بإعادة التقديم (حرفي القديم)
      await db.verificationVote
        .deleteMany({ where: { verificationId: existing.id } })
        .catch(bestEffort("cleanup", "best-effort cleanup delete failed"));
      await db.identityVerification
        .delete({ where: { id: existing.id } })
        .catch(bestEffort("cleanup", "best-effort cleanup delete failed"));
    }

    // الفحص الذكي بالرؤية (glm-4.6v) — آمن الفشل: أي خطأ يعيد "review"
    const analysis: KycAnalysis = await analyzeIdPhoto(cleanPhoto);
    let status = statusFromVerdict(analysis.verdict);

    // ── إشارة التكرار عبر الحسابات (v8-F: pHash + Hamming) ──
    // نفس صورة الوجه من حساب آخر = إشارة احتيال موثقة OWASP OAT:
    // تُسجَّل للأدمن/المراجعة ولا تُحجب تلقائياً (مبدأ آمن الفشل)، لكنها
    // تمنع المسار السريع المجتمعي — القرار البشري يتقدم.
    let duplicateSignal: { kind: "exact" | "near"; note: string } | null = null;
    if (guard.phash) {
      const others = await db.identityVerification.findMany({
        where: { userId: { not: user.id }, phash: { not: null } },
        select: { id: true, phash: true, status: true },
        orderBy: { createdAt: "desc" },
        take: 500,
      });
      const exact = others.find((o) => o.phash === guard.phash);
      const near = exact
        ? undefined
        : others.find(
            (o) => hammingDistanceHex(o.phash ?? "", guard.phash) <= PHASH_NEAR_THRESHOLD
          );
      if (exact || near) {
        duplicateSignal = {
          kind: exact ? "exact" : "near",
          note: exact
            ? "صورة مطابقة تماماً لطلب توثيق حساب آخر"
            : "صورة شبه مطابقة لطلب توثيق حساب آخر",
        };
        // المسار السريع يُحجب — التكرار يمر بمراجعة يدوية بشرية
        status = "pending";
      }
    }

    const aiAnalysis: Record<string, unknown> = {
      kind: "vlm_analysis",
      score: analysis.score,
      verdict: analysis.verdict,
      findings: duplicateSignal
        ? [duplicateSignal.note, ...analysis.findings]
        : analysis.findings,
      at: new Date().toISOString(),
    };
    if (duplicateSignal) {
      aiAnalysis.duplicateSignal = duplicateSignal.kind;
    }
    if (notes) aiAnalysis.notes = notes;

    const verification = await db.identityVerification.create({
      data: {
        userId: user.id,
        facePhoto: cleanPhoto, // نسخة نظيفة معاد ترميزها — بلا EXIF/GPS (F1)
        phash: guard.phash, // بصمة إدراكية — كشف التكرار عبر الحسابات
        status,
        aiAnalysis: JSON.stringify(aiAnalysis),
        aiScore: analysis.score,
        // الرفض الآلي يحمل سببًا مقروءًا لإعادة التقديم الواعية
        rejectionReason:
          analysis.verdict === "fail" ? analysis.findings.join(" · ") : null,
      },
    });

    // رسالة الحالة تتبع نتيجة الفحص الذكي
    const verdictMsg =
      analysis.verdict === "pass" && !duplicateSignal
        ? "اجتازت صورتك الفحص الذكي — دخلت قائمة التصويت المجتمعي مباشرة (موافقات 5 أعضاء موثّقين تفصلك عن التوثيق)."
        : analysis.verdict === "fail"
          ? `لم تجتز صورتك الفحص الذكي: ${analysis.findings.join(" · ")} — يمكنك تحسين الصورة وإعادة التقديم.`
          : duplicateSignal
            ? `${duplicateSignal.note} — طلبك يخضع للمراجعة اليدوية بحكم تكرار الصورة.`
            : "تم استلام صورتك وستُراجع يدويًا/مجتمعيًا (تعذّر الفحص الذكي التلقائي).";

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "trust",
          title: "تم استلام طلب التحقق",
          message: notes
            ? `${verdictMsg} (ملاحظاتك مرفقة بالطلب)`
            : verdictMsg,
        },
      })
      .catch(bestEffort("side-effect", "best-effort state update failed"));

    return NextResponse.json(
      {
        verification: {
          id: verification.id,
          status: verification.status,
          aiScore: verification.aiScore,
          requiredApprovals: verification.requiredApprovals,
          createdAt: verification.createdAt.toISOString(),
        },
        aiAnalysis: {
          score: analysis.score,
          verdict: analysis.verdict,
          findings: analysis.findings,
        },
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/identity/submit", "identity submit error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر معالجة طلب التوثيق — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
