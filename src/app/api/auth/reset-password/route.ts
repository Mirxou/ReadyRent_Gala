import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { checkLoginRateLimit, getClientIp } from "@/lib/rate-limiter";

/**
 * ═══════════════════════════════════════════════════════════════
 * STANDARD.Rent — Reset Password API Route (مهمة 7-a)
 * POST /api/auth/reset-password — إعادة تعيين كلمة المرور برمز الاستعادة
 * ═══════════════════════════════════════════════════════════════
 * منقول من _legacy_app/api/auth/reset-password/route.ts مع التكييف:
 * - المغلف {success, data} ← JSON مجرّد وأخطاء عربية
 * - logger ← console.error
 * - checkSmsRateLimit (3/ساعة/IP) غير موجود في التطبيق النشط ←
 *   checkLoginRateLimit (5/15د/IP) — أقرب محدّد متاح لصرامة المانح
 * - الحقول: المهمة ترسل {token, newPassword} والمانح {token, password,
 *   confirmPassword} → نقبل الصورتين معاً (newPassword أو password،
 *   والتأكيد اختياري — يُفحص التطابق فقط إن وُجد)
 * - آلية المانح حرفياً (إصلاح P2-32): هاش bcrypt للرمز مخزَّن في
 *   ActivityLog بصيغة "reset_token:<hash>:<expiresAtMs>" — نجلب أحدث 100
 *   سجل من آخر ساعة، نقارن بـ bcrypt.compare (وقت ثابت)، نفحص الانتهاء،
 *   ثم تحديث كلمة المرور + حذف رموز المستخدم (استخدام واحد) داخل معاملة
 *   ذرّية، وسجل ActivityLog جديد action=password_reset target=auth
 * - الهاش bcrypt بجولات 10 (توجيه المهمة) — المانح كان 12
 * - ⚠ إصلاح انحراف موثَّق: شرط المانح `lastColon === secondColon → continue`
 *   كان يرفض كل سطر صالح — هاش bcrypt لا يحتوي ':' فالسطر الصحيح
 *   "reset_token:<hash>:<ms>" يحتوي قولبين اثنين فقط، والشرط (المكتوب
 *   أصلاً لصيغة ISO القديمة متعددة القولبين) يقصّه دائماً فيفشل كل
 *   رمز صالح. اتبعنا قصد المانح الموثَّق في تعليقه: «ننقسم على أول
 *   قولبين وكل ما بينهما هو الهاش» — التحقق البخيري أثبت أن الصيغة
 *   المخزنة تحمل قولبين اثنين بالضبط.
 * - المانح لا يبطل الجلسات القائمة عند إعادة التعيين → نٌقل حرفياً (بلا إبطال)
 */
export async function POST(req: NextRequest) {
  // ── تحديد المعدل: منع قصف إعادة التعيين (المانح: 3/ساعة/IP) ──
  const ip = getClientIp(req);
  const rateCheck = await checkLoginRateLimit(ip);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: "طلبات كثيرة جداً — حاول بعد قليل" },
      { status: 429 }
    );
  }

  try {
    // ── حدّ حجم الجسم 1024 بايت (يكفي الرمز + كلمتي المرور) ──
    const raw = await req.text().catch(() => "");
    if (raw.length > 1024) {
      return NextResponse.json(
        { error: "بيانات كبيرة جداً" },
        { status: 413 }
      );
    }
    const body: Record<string, unknown> = raw
      ? JSON.parse(raw) as Record<string, unknown>
      : {};

    // ── استخراج الحقول (camelCase للمهمة + snake_case للمانح) ──
    const token =
      typeof body.token === "string" && body.token ? body.token : "";
    const password =
      (typeof body.newPassword === "string" ? body.newPassword : undefined) ??
      (typeof body.password === "string" ? body.password : "");
    const confirmPassword =
      (typeof body.confirmPassword === "string"
        ? body.confirmPassword
        : undefined) ??
      (typeof body.confirm_password === "string"
        ? body.confirm_password
        : undefined);

    if (!token || !password) {
      return NextResponse.json(
        { error: "جميع الحقول مطلوبة" },
        { status: 400 }
      );
    }

    // تطابق كلمتي المرور (إن وُجد التأكيد — كما في المانح)
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return NextResponse.json(
        { error: "كلمتا المرور غير متطابقتين" },
        { status: 400 }
      );
    }

    // ── قواعد قوة كلمة المرور (إصلاح P2-34 في المانح، حرفياً) ──
    if (password.length < 8) {
      return NextResponse.json(
        { error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل" },
        { status: 400 }
      );
    }
    if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      return NextResponse.json(
        { error: "كلمة المرور يجب أن تحتوي على حرف ورقم على الأقل" },
        { status: 400 }
      );
    }

    // ── مسح سجلات reset_token غير المنتهية ومقارنة هاش bcrypt (P2-32) ──
    // نجلب فقط سجلات آخر ساعة (بمطابقة عمر الرمز) بحدّ 100 سجل — كما في المانح
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const candidates = await db.activityLog.findMany({
      where: {
        action: { startsWith: "reset_token:" },
        target: "password_reset",
        createdAt: { gte: oneHourAgo },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    let matchedLog: { id: string; userId: string; action: string } | null = null;

    for (const log of candidates) {
      // الصيغة المخزنة: "reset_token:<bcryptHash>:<expiresAtMs>"
      // ملاحظة المانح: هاشات bcrypt تفصلها '$' لا ':' لذا ننقسم على أول
      // قولبين وكل ما بينهما هو الهاش، وما بعد الثاني هو وقت الانتهاء.
      // (انظر الانحراف الموثَّق أعلاه: شرط المانح lastColon===secondColon
      // كان يقصّ كل سطر صالح ذي قولبين اثنين — أُسقط مع تكييف الصيغة)
      const firstColon = log.action.indexOf(":");
      const secondColon = log.action.indexOf(":", firstColon + 1);
      if (firstColon === -1 || secondColon === -1) {
        continue;
      }

      const storedHash = log.action.slice(firstColon + 1, secondColon);
      const expiresAtMsStr = log.action.slice(secondColon + 1);

      // فحص سريع: هل الرمز ما يزال صالحاً زمنياً؟
      const expiresAtMs = parseInt(expiresAtMsStr, 10);
      if (!Number.isFinite(expiresAtMs) || Date.now() > expiresAtMs) {
        continue;
      }

      // مقارنة bcrypt — وقت ثابت
      try {
        if (await bcrypt.compare(token, storedHash)) {
          matchedLog = log;
          break;
        }
      } catch {
        // هاش تالف — تجاوز
        continue;
      }
    }

    if (!matchedLog) {
      return NextResponse.json(
        { error: "رمز إعادة التعيين غير صالح أو منتهي الصلاحية" },
        { status: 400 }
      );
    }

    const userId = matchedLog.userId;

    // هاش كلمة المرور الجديدة
    const passwordHash = await bcrypt.hash(password, 10);

    // تحديث كلمة المرور وحذف الرموز المستهلكة ذرّياً (كما في المانح)
    // SEC-VICTORY (H-2): إبطال كل جلسات المستخدم القائمة داخل نفس المعاملة —
    // المانح لم يفعلها (نقل حرفي موثَّق أعلاه) لكن جلسة مسروقة يجب أن
    // تسقط فور تغيير كلمة المرور، وإلا تبقى صالحة 7 أيام.
    await db.$transaction([
      db.user.update({
        where: { id: userId },
        data: { passwordHash },
      }),
      // حذف رموز إعادة التعيين لهذا المستخدم (استخدام واحد)
      db.activityLog.deleteMany({
        where: {
          userId,
          action: { startsWith: "reset_token:" },
          target: "password_reset",
        },
      }),
      // إبطال كل جلسات المستخدم — إعادة التعيين طرد شامل للجلسات القديمة
      db.session.deleteMany({ where: { userId } }),
    ]);

    // سجل عملية إعادة التعيين (كما في المانح)
    await db.activityLog.create({
      data: {
        userId,
        action: "password_reset",
        target: "auth",
      },
    });

    return NextResponse.json({
      message: "تم إعادة تعيين كلمة المرور بنجاح",
    });
  } catch (e) {
    console.error("auth/reset-password error:", e);
    return NextResponse.json(
      { error: "حدث خطأ أثناء إعادة تعيين كلمة المرور" },
      { status: 500 }
    );
  }
}
