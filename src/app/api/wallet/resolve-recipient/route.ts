import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { normalizeDzPhone } from "@/lib/phone";

/**
 * ═══════════════════════════════════════════════════════════════
 * STANDARD — Resolve Recipient API Route (مهمة 7-a)
 * GET /api/wallet/resolve-recipient?identifier=<بريد_أو_هاتف>
 * ═══════════════════════════════════════════════════════════════
 * منقول من _legacy_app/api/wallet/resolve-recipient/route.ts مع التكييف:
 * - المغلف {success, data} ← JSON مجرّد بأسلوب camelCase للتطبيق النشط
 * - getSessionFromRequest ← getSessionUser / logger ← console.error
 * المنطق حرفياً: يحوّل معرّف بشري مقروء (بريد أو هاتف) إلى معرّف مستخدم
 * (البريد بأحرف صغيرة، الهاتف مُطبَّع قبل المطابقة — PHONE-UNIQUE v:
 * كل الأرقام المخزّنة بصيغة 0XXXXXXXXX الموحّدة، والمستخدم النشط فقط).
 * لا نكشف إن كان المستقبِل هو المرسل نفسه — مسار التحويل يتكفل بذلك.
 */

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "يجب تسجيل الدخول للاستعلام عن مستلم" },
        { status: 401 }
      );
    }

    const identifier = req.nextUrl.searchParams.get("identifier")?.trim();
    if (!identifier || identifier.length < 3) {
      return NextResponse.json(
        { error: "المعرّف قصير جداً" },
        { status: 400 }
      );
    }

    // البريد أولاً (غير حساس للحالة) ثم الهاتف — PHONE-UNIQUE (v):
    // المُدخَل يُطبَّع (05…/‎+213…/مسافات) قبل المطابقة كي يجد الحساب
    // مهما كانت صيغة الكتابة، والمخزون كلّه بصيغة موحّدة مضمونة فريدة.
    const normalizedIdentifier = normalizeDzPhone(identifier);
    const phoneCondition = normalizedIdentifier
      ? { phone: normalizedIdentifier }
      : { phone: { in: [] } as never }; // ليست هاتفاً صالحاً → فرع الهاتف مستحيل التطابق
    const found = await db.user.findFirst({
      where: {
        OR: [{ email: identifier.toLowerCase() }, phoneCondition],
        isActive: true,
      },
      select: {
        id: true,
        username: true,
        firstName: true,
        lastName: true,
        email: true,
        isVerified: true,
        trustScore: true,
      },
    });

    if (!found) {
      return NextResponse.json(
        { error: "المستلم غير موجود" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      recipient: {
        id: found.id,
        name:
          [found.firstName, found.lastName].filter(Boolean).join(" ") ||
          found.username ||
          found.email.split("@")[0],
        username: found.username,
        isVerified: found.isVerified,
        trustScore: found.trustScore,
      },
    });
  } catch (e) {
    logger.error("api/api/wallet/resolve-recipient", "wallet/resolve-recipient error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "خطأ داخلي" }, { status: 500 });
  }
}
