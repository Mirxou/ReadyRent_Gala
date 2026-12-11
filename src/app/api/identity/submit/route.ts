import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { checkVerificationSubmitRateLimit } from "@/lib/rate-limiter";

// ═══════════════════════════════════════════════════════════════
// POST /api/identity/submit — تقديم طلب توثيق هوية (صورة وجه)
// منقول من donor (api/verification/submit) مع تكييفين موثّقين:
//   • الصورة تُخزَّن مباشرة في IdentityVerification.facePhoto كـ data URL
//     base64 — لا Cloudinary في هذه البيئة (الحقل نصي حرّ فيستوعبها؛
//     كان يحمل base64 تاريخياً قبل رفعه للسحابة).
//   • لا تحليل VLM متاحاً — الحالة "pending" لمراجعة يدوية/مجتمعية،
//     aiScore = 0 (حرفي القديم). الملاحظات notes اختيارية وتُحفظ في
//     aiAnalysis كسلسلة JSON { kind:"submission_notes", notes } لأنه
//     الحقل النصي JSON الوحيد الحرّ (لا عمود notes في المخطط).
//   • قيم الحالة متطابقة مع GET /api/identity (pending/community_review/
//     verified/rejected/...) كي تظهر القائمة والنموذج بمنطق واحد.
// ═══════════════════════════════════════════════════════════════

// 5 ميجابايت ثنائياً ≈ 6.7 مليون محرفاً بعد base64 — 7Mi حداً أعلى
const MAX_DATA_URL_LENGTH = 7 * 1024 * 1024;
const MAX_NOTES = 500;

const ALLOWED_MIME_PREFIXES = [
  "data:image/jpeg",
  "data:image/png",
  "data:image/webp",
  "data:image/gif",
];

/** POST — مستخدم مسجّل + حد 3 طلبات/ساعة (حماية نمو قاعدة البيانات). */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "يلزم تسجيل الدخول" }, { status: 401 });
    }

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
        .catch(() => {});
      await db.identityVerification
        .delete({ where: { id: existing.id } })
        .catch(() => {});
    }

    const verification = await db.identityVerification.create({
      data: {
        userId: user.id,
        facePhoto: photoDataUrl, // data URL base64 (بديل Cloudinary المحلي)
        status: "pending", // مراجعة يدوية/مجتمعية — لا VLM في هذه البيئة
        aiAnalysis: notes
          ? JSON.stringify({ kind: "submission_notes", notes })
          : null,
        aiScore: 0,
      },
    });

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "trust",
          title: "تم استلام طلب التحقق",
          message: notes
            ? `تم استلام صورتك بنجاح مع ملاحظاتك وسيتم مراجعتها يدوياً من قبل فريقنا.`
            : "تم استلام صورتك بنجاح وسيتم مراجعتها يدوياً من قبل فريقنا.",
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        verification: {
          id: verification.id,
          status: verification.status,
          aiScore: verification.aiScore,
          requiredApprovals: verification.requiredApprovals,
          createdAt: verification.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("identity submit error:", e);
    return NextResponse.json(
      { error: "تعذّر معالجة طلب التوثيق — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
