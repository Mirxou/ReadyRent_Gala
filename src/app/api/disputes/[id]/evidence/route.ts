import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { resolveDisputeViewerRole } from "@/lib/bookings/booking-access";
import {
  checkCreateRateLimit,
  getClientIp,
} from "@/lib/rate-limiter";
import {
  verifyImageDocument, sanitizeImageDataUrl, MAX_DATA_URL_LENGTH,
} from "@/lib/kyc/upload-guard";

// ═══════════════════════════════════════════════════════════════
// POST /api/disputes/[id]/evidence — إرفاق دليل بنزاع
// التكيّف عن donor (كان multipart → files API غير منقول):
//   • الجسم JSON { fileName, dataUrl, note } حيث dataUrl رابط بيانات
//     base64 (data:...;base64,...) بحجم أقصى ~5 ميجابايت (بعد الشيفرنة).
//   • آلية التخزين (المخطط مصدر الحقيقة — لا حقل ملفات في Dispute):
//     يُخزّن الدليل كرسالة DisputeMessage من طرف المستخدم محتواها سلسلة
//     JSON: { kind:"evidence", fileName, dataUrl, note } — والواجهة
//     تفكّها وتعرض الدليل كبطاقة مرفق (parseEvidence في disputes-view).
//   • الصيغ المقبولة: JPG/PNG/WebP/GIF أو MP4 (روح القائمة القديمة؛
//     SVG محجوب صراحةً لخطر السكربتات المخزّنة).
// ═══════════════════════════════════════════════════════════════

// 5 ميجابايت ثنائياً ≈ 6.7 مليون محرفاً بعد base64 — 7Mi محارف حداً أعلى
const MAX_FILE_NAME = 200;
const MAX_NOTE = 500;

const ALLOWED_DATA_URL_PREFIXES = [
  "data:image/jpeg",
  "data:image/png",
  "data:image/webp",
  "data:image/gif",
  "data:video/mp4",
];

/** M-10: فحص magic bytes لملف MP4 — صندوق ftyp عند الإزاحة 4
 *  (لا sharp للفيديو، فالفحص اليدوي هو خط الدفاع ضد التزوير). */
function looksLikeMp4(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  const ftyp = buffer.subarray(4, 8).toString("latin1");
  return ftyp === "ftyp";
}

/** POST — طرف النزاع فقط (صاحبه / بائع المنتج / إدارة) + حد إنشاء عام. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { id } = await params;

    // حد الإنشاء العام (20/دقيقة/IP) — حماية من تضخيم قاعدة البيانات
    const rateCheck = await checkCreateRateLimit(getClientIp(req));
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "تجاوزت حد الإرفاق — انتظر قليلاً ثم حاول مجدداً" },
        { status: 429 }
      );
    }

    const dispute = await db.dispute.findUnique({
      where: { id },
      include: { booking: true },
    });
    if (!dispute) {
      return NextResponse.json({ error: "النزاع غير موجود" }, { status: 404 });
    }

    // التفويض: صاحب النزاع / بائع منتج الحجز / إدارة — عبر resolveDisputeViewerRole
    const myRole = await resolveDisputeViewerRole(user.id, user.role, dispute);
    if (myRole === "none") {
      return NextResponse.json(
        { error: "غير مصرّح برفع أدلة إلى هذا النزاع" },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    const fileName =
      typeof body?.fileName === "string" ? body.fileName.trim() : "";
    let dataUrl = typeof body?.dataUrl === "string" ? body.dataUrl : "";
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, MAX_NOTE) : "";

    if (!fileName || fileName.length > MAX_FILE_NAME) {
      return NextResponse.json(
        { error: "اسم ملف الدليل مطلوب (200 حرفاً كحد أقصى)" },
        { status: 400 }
      );
    }
    if (!dataUrl.startsWith("data:") || !dataUrl.includes(";base64,")) {
      return NextResponse.json(
        { error: "رابط بيانات الدليل غير صالح — يلزم data URL بصيغة base64" },
        { status: 400 }
      );
    }
    if (!ALLOWED_DATA_URL_PREFIXES.some((p) => dataUrl.startsWith(p))) {
      return NextResponse.json(
        { error: "صيغة الدليل غير مدعومة — JPG أو PNG أو WebP أو GIF أو MP4" },
        { status: 415 }
      );
    }
    if (dataUrl.length > MAX_DATA_URL_LENGTH) {
      return NextResponse.json(
        { error: "حجم الدليل يتجاوز الحد الأقصى (5 ميجابايت تقريباً)" },
        { status: 413 }
      );
    }

    // M-10: فحص المحتوى الفعلي (magic bytes) لا البادئة المُعلنة فقط —
    // البادئة نصية قابلة للتزوير، والصورة المفكوكة هي الحقيقة.
    const evidenceBuffer = Buffer.from(
      dataUrl.slice(dataUrl.indexOf(",") + 1),
      "base64"
    );
    if (dataUrl.startsWith("data:video/")) {
      if (!looksLikeMp4(evidenceBuffer)) {
        return NextResponse.json(
          { error: "محتوى الملف ليس فيديو MP4 صالحاً (فحص المحتوى الفعلي)" },
          { status: 415 }
        );
      }
    } else {
      const guard = await verifyImageDocument(dataUrl, ALLOWED_DATA_URL_PREFIXES);
      if (!guard.ok) {
        return NextResponse.json(
          { error: guard.reason ?? "محتوى الدليل ليس صورة صالحة" },
          { status: 415 }
        );
      }
    }

    // ── F1 (Phase F): إزالة EXIF/GPS من صور الأدلة قبل التخزين ──
    // الفيديو MP4 يُتخطّى بلا معالجة (sharp لا يعالج الفيديو — لا ميتاداتا
    // GPS فيه أساساً بالفحص أعلاه)، والصور تُعاد ترميزها نظيفة — الأصل
    // المُحمّل لا يلمس قاعدة البيانات أبداً (خصوصية 18-07).
    if (!dataUrl.startsWith("data:video/")) {
      const sanitized = await sanitizeImageDataUrl(dataUrl, ALLOWED_DATA_URL_PREFIXES);
      if (!sanitized.ok) {
        return NextResponse.json(
          { error: sanitized.reason },
          { status: 400 }
        );
      }
      dataUrl = sanitized.dataUrl;
    }

    // الدليل رسالة طرفية محتواها JSON — الواجهة تفكّ kind:"evidence"
    const payload = JSON.stringify({
      kind: "evidence",
      fileName,
      dataUrl,
      note: note || null,
    });

    const message = await db.disputeMessage.create({
      data: {
        disputeId: id,
        senderId: user.id,
        type: "message",
        message: payload,
      },
    });

    return NextResponse.json(
      {
        message: {
          id: message.id,
          disputeId: message.disputeId,
          senderId: message.senderId,
          type: message.type,
          message: message.message,
          createdAt: message.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (e) {
    logger.error("api/disputes/[id]/evidence", "dispute evidence error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "فشل إرفاق الدليل — حاول مجدداً" },
      { status: 500 }
    );
  }
}
