import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { parseJsonArray } from "@/lib/utils";
import { computeContractHash } from "@/lib/bookings/contract-terms";
import { sanitizeImageDataUrl } from "@/lib/kyc/upload-guard";
import { getClientIp } from "@/lib/rate-limiter";

/**
 * POST /api/contracts/[id]/sign — توقيع المستأجر (حرفي من القديم):
 * • المسودة فقط قابلة للتوقيع
 * • إعادة حساب SHA-256 للشروط ومقارنتها بالبصمة المخزنة (كشف تلاعب → 409)
 * • تسجيل IP + الزمن كتوقيع إلكتروني معتمد (القانون 18-05)
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const { id } = await params;

    // توقيع المستأجر — الطريقتان معًا (رسم باليد أو كتابة حقيقية):
    // • signatureImage (PNG data URL) — اختياري؛ يُرفق مع التوثيق الإلكتروني
    // • signatureType "drawn" | "typed" — طريقة إبرام العقد
    // • typedName — الاسم المكتوب في وضع «التوقيع الحقيقي المكتوب»
    let signatureImage: string | null = null;
    let signatureType: "drawn" | "typed" = "drawn";
    let typedName: string | null = null;
    try {
      const body = await req.json().catch(() => null);
      if (body && typeof body.signatureImage === "string") {
        signatureImage = body.signatureImage;
      }
      if (body?.signatureType === "typed") signatureType = "typed";
      if (typeof body?.typedName === "string" && body.typedName.trim()) {
        typedName = body.typedName.trim().slice(0, 60);
      }
    } catch {
      signatureImage = null;
    }
    if (signatureType === "typed" && !typedName) {
      return NextResponse.json(
        { error: "اسم التوقيع المكتوب مطلوب في وضع التوقيع الحقيقي" },
        { status: 400 }
      );
    }
    if (signatureImage !== null) {
      const validImage =
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(signatureImage) &&
        signatureImage.length <= 600_000;
      if (!validImage) {
        return NextResponse.json(
          {
            error:
              "صورة التوقيع غير صالحة — يجب أن تكون صورة PNG بحجم معقول (رسم من لوحة التوقيع)",
          },
          { status: 400 }
        );
      }
      // ── F1 (Phase F): إزالة EXIF/GPS من صورة التوقيع قبل حفظها في العقد ──
      // التوقيع إثبات قانوني — يُخزَّن النسخة المعاد ترميزها نظيفة (خصوصية 18-07).
      const sanitized = await sanitizeImageDataUrl(signatureImage, [
        "data:image/png",
        "data:image/jpeg",
        "data:image/webp",
      ]);
      if (!sanitized.ok) {
        return NextResponse.json(
          { error: sanitized.reason },
          { status: 400 }
        );
      }
      signatureImage = sanitized.dataUrl;
    }

    const contract = await db.contract.findUnique({
      where: { id },
      include: { booking: { select: { userId: true } } },
    });
    if (!contract) {
      return NextResponse.json({ error: "العقد غير موجود" }, { status: 404 });
    }

    // الموقّع يجب أن يكون المستأجر صاحب الحجز
    if (contract.booking.userId !== user.id) {
      return NextResponse.json(
        { error: "التوقيع مخصّص للمستأجر صاحب الحجز" },
        { status: 403 }
      );
    }

    if (contract.status !== "draft") {
      return NextResponse.json(
        { error: `لا يمكن توقيع عقد بحالة "${contract.status}" — المسودة فقط قابلة للتوقيع` },
        { status: 400 }
      );
    }

    // كشف التلاعب: البصمة المخزنة يجب أن تطابق إعادة الحساب الحتمية
    if (contract.terms && contract.contractHash) {
      const recomputed = computeContractHash(contract.terms, contract.bookingId);
      if (recomputed !== contract.contractHash) {
        return NextResponse.json(
          {
            error: "فشل التحقق من سلامة العقد — البصمة لا تطابق الشروط (تلاعب محتمل)",
            code: "TAMPER_DETECTED",
          },
          { status: 409 }
        );
      }
    }

    const signature = JSON.stringify({
      signerId: user.id,
      signerEmail: user.email,
      signedAt: new Date().toISOString(),
      // أثر التوقيع القانوني بقاعدة العميل الوحيدة الموثقة (آخر مدخل —
      // الأقرب بروكسي إلينا) عبر getClientIp بدل أول مدخل قابل للتزوير.
      ip: getClientIp(req),
      drawnSignature: signatureImage,
      signatureType,
      typedName,
    });

    const updated = await db.$transaction(async (tx) => {
      const parties = parseJsonArray<{         role: string;         name: string;         email: string;         signed?: boolean;       }>(contract.parties);
      const marked = parties.map((p) =>
        p.role === "renter" ? { ...p, signed: true } : p
      );

      return tx.contract.update({
        where: { id: contract.id },
        data: {
          status: "signed",
          renterSignature: signature,
          signedAt: new Date(),
          parties: JSON.stringify(marked),
        },
      });
    });

    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "system",
          title: "تم توقيع العقد",
          message: "تم تسجيل توقيعك الإلكتروني بنجاح — العقد نافذ وفق القانون 18-05.",
        },
      })
      .catch(bestEffort("side-effect", "best-effort state update failed"));

    return NextResponse.json({
      contract: {
        id: updated.id,
        status: updated.status,
        signedAt: updated.signedAt,
      },
    });
  } catch (e) {
    logger.error("api/contracts/[id]/sign", "contract sign error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر توقيع العقد" }, { status: 500 });
  }
}
