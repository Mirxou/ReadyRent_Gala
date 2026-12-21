import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { getSessionUser, hashSessionToken } from "@/lib/session";
import { checkGeneralRateLimit, getClientIp } from "@/lib/rate-limiter";

/**
 * ═══════════════════════════════════════════════════════════════
 * STANDARD — Change Password API Route (مهمة 7-a)
 * POST /api/auth/change-password — تغيير كلمة مرور المستخدم الحالي
 * ═══════════════════════════════════════════════════════════════
 * منقول من _legacy_app/api/auth/change-password/route.ts مع التكييف:
 * - المغلف {success, data} ← JSON مجرّد وأخطاء عربية
 * - getSessionFromRequest ← getSessionUser / logger ← console.error
 * - zod ← تحقق يدوي بنفس القواعد العربية (المسارات النشطة لا تستخدم zod)
 * - المانح يقيّد بـ checkWalletRateLimit(userId) — في التطبيق النشط نستخدم
 *   checkGeneralRateLimit(IP) لأن 60/دقيقة كافية لتغيير كلمة المرور
 *   (المانح لم يستخدم checkLoginRateLimit فلا نستخدمه — تعليمات المهمة)
 * - bcrypt.compare للتحقق من الحالية، وhash بجولات 10 (توجيه المهمة؛
 *   المانح كان 12 عبر hashPassword)
 * - المانح لا يبطل الجلسات الأخرى ولا يكتب ActivityLog هنا → نٌقل حرفياً
 */

const BCRYPT_ROUNDS = 10;

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "يجب تسجيل الدخول لتغيير كلمة المرور" },
        { status: 401 }
      );
    }

    // ── تحديد المعدل: عام 60/دقيقة/IP (المانح استعمل checkWalletRateLimit) ──
    const ip = getClientIp(req);
    const rateCheck = await checkGeneralRateLimit(ip);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "محاولات كثيرة — انتظر قليلاً ثم حاول مجدداً" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const b = body as Record<string, unknown>;

    // ── استخراج الحقول (camelCase فقط — الأسماء المسننة بلا مستدعٍ حي) ──
    const currentPassword =
      typeof b.currentPassword === "string" ? b.currentPassword : "";
    const newPassword =
      typeof b.newPassword === "string" ? b.newPassword : "";

    // ── قواعد المانح (changePasswordSchema) ──
    if (!currentPassword) {
      return NextResponse.json(
        { error: "كلمة المرور الحالية مطلوبة" },
        { status: 400 }
      );
    }
    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: "كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل" },
        { status: 400 }
      );
    }
    // تعقيد خفيف: حرف ورقم على الأقل (إصلاح P2 في المانح)
    if (!/[a-zA-Z]/.test(newPassword) || !/\d/.test(newPassword)) {
      return NextResponse.json(
        { error: "كلمة المرور يجب أن تحتوي على حرف ورقم على الأقل" },
        { status: 400 }
      );
    }

    // ── جلب المستخدم مع الهاش الحالي ──
    const dbUser = await db.user.findUnique({
      where: { id: user.id },
      select: { id: true, passwordHash: true },
    });
    if (!dbUser) {
      return NextResponse.json(
        { error: "المستخدم غير موجود" },
        { status: 404 }
      );
    }

    // ── التحقق من كلمة المرور الحالية ──
    const isValid = await bcrypt.compare(currentPassword, dbUser.passwordHash);
    if (!isValid) {
      return NextResponse.json(
        { error: "كلمة المرور الحالية غير صحيحة" },
        { status: 401 }
      );
    }

    // ── رفض إعادة استخدام نفس كلمة المرور (كما في المانح) ──
    if (currentPassword === newPassword) {
      return NextResponse.json(
        { error: "كلمة المرور الجديدة لا يمكن أن تكون مطابقة للقديمة" },
        { status: 400 }
      );
    }

    // ── الهاش والتحديث ──
    const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    // SEC-VICTORY (H-2): إبطال كل جلسات المستخدم الأخرى (استثناء الجلسة
    // الحالية) — تغيير كلمة المرور يجب أن يطرد الجلسات المسروقة/المتزامنة.
    // المانح لم يفعلها (نقل حرفي موثَّق) — علاج ثغرة جلسة تبقى 7 أيام.
    const currentToken = req.cookies.get("sr_session")?.value;
    await db.$transaction([
      db.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash },
      }),
      db.session.deleteMany({
        // المقارنة بالتوكن المجزأ SHA-256 — المخزن مجزأ، والنص الخام يحذف
        // كل الجلسات بما فيها الحالية (يُسجّل الخروج من تغيير كلمة المرور).
        where: {
          userId: user.id,
          ...(currentToken
            ? { token: { not: hashSessionToken(currentToken) } }
            : {}),
        },
      }),
    ]);

    return NextResponse.json({
      message: "تم تغيير كلمة المرور بنجاح",
    });
  } catch (e) {
    logger.error("api/api/auth/change-password", "auth/change-password error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء تغيير كلمة المرور" },
      { status: 500 }
    );
  }
}
