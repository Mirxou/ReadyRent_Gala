import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { normalizeDzPhone } from "@/lib/phone";

/**
 * ═══════════════════════════════════════════════════════════════
 * STANDARD — Auth Profile API Route (مهمة 7-a)
 * GET  /api/auth/profile — جلب الملف الشخصي الكامل للمستخدم الحالي
 * PATCH /api/auth/profile — تحديث الملف الشخصي (الاسم/الهاتف/اسم المستخدم)
 * ═══════════════════════════════════════════════════════════════
 * منقول من _legacy_app/api/auth/profile/route.ts مع التكييف:
 * - المغلف {success, data} ← JSON مجرّد (بلا مغلف) وأخطاء عربية
 * - getSessionFromRequest ← بوابة الجلسة الموحدة (@/lib/auth-gate)
 * - logger ← console.error
 * - حقول المخطط الجديد (SQLite): لا مدينة/تفضيلات/سمة — الحقول القابلة
 *   للتحديث فقط: firstName/lastName/phone/username (وقواعد التحقق من
 *   مانح التبرع: الأسماء ≤100، الهاتف ≤20، اسم المستخدم 3–30 + فرادة)
 * - تحقق فرادة اسم المستخدم منقولة من مسار التسجيل في المانح
 *   (USERNAME_EXISTS ← رسالة عربية بحالة 409)
 */

/** شكل حمولة الملف الشخصي — نفس الشكل في GET و PATCH (التواريخ ISO) */
function profilePayload(user: {
  id: string;
  email: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  role: string;
  trustScore: number;
  walletBalance: number | bigint; // درع Phase L — bigint على مخطط PG
  isVerified: boolean;
  is2FaEnabled: boolean;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: user.role,
    trustScore: user.trustScore,
    walletBalance: Number(user.walletBalance), // Number(): درع Phase L
    isVerified: user.isVerified,
    is2FaEnabled: user.is2FaEnabled,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const sessionUser = gate.user;
    // قراءة حية للسجل الكامل للملف الشخصي — الجلسة تحمل الإسقاط الصادق
    // التسعة فقط، وphone/is2FaEnabled/createdAt حقول بروفايل تُقرأ من المصدر.
    const user = await db.user.findUnique({
      where: { id: sessionUser.id },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        trustScore: true,
        walletBalance: true,
        isVerified: true,
        is2FaEnabled: true,
        createdAt: true,
      },
    });
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    return NextResponse.json(profilePayload(user));
  } catch (e) {
    logger.error("api/auth/profile", "auth/profile GET error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "حدث خطأ داخلي في الخادم" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const sessionUser = gate.user;
    // فرادة الهاتف واسم المستخدم تحتاج القيمتين الحاليتين — قراءة حية بدل
    // كائن الجلسة (الإسقاط الصادق التسعة لا يحملهما).
    const user = await db.user.findUnique({
      where: { id: sessionUser.id },
      select: { id: true, phone: true, username: true },
    });
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const b = body as Record<string, unknown>;

    // ── استخراج الحقول (camelCase فقط — الواجهة ترسل camelCase) ──
    const firstName =
      typeof b.firstName === "string" ? b.firstName.trim() : undefined;
    const lastName =
      typeof b.lastName === "string" ? b.lastName.trim() : undefined;
    const phone = typeof b.phone === "string" ? b.phone.trim() : undefined;
    const username =
      typeof b.username === "string" ? b.username.trim() : undefined;

    // ── قواعد التحقق من المانح (مضمّنة هنا — لا ملف validators.ts) ──
    if (firstName !== undefined && firstName.length > 100) {
      return NextResponse.json(
        { error: "الاسم الأول طويل جداً" },
        { status: 400 }
      );
    }
    if (lastName !== undefined && lastName.length > 100) {
      return NextResponse.json(
        { error: "الاسم الأخير طويل جداً" },
        { status: 400 }
      );
    }
    if (phone !== undefined && phone.length > 20) {
      return NextResponse.json({ error: "رقم الهاتف غير صالح" }, { status: 400 });
    }
    // PHONE-UNIQUE (v): الهاتف معرّف دخول — إن قُدّم فيجب أن يكون جزائرياً
    // صالحاً ويُخزَّن مُطبَّعاً (null يسمح بمسحه). سابقاً: أي نص ≤ 20 حرفاً.
    const normalizedPhone =
      phone !== undefined && phone !== "" ? normalizeDzPhone(phone) : null;
    if (phone !== undefined && phone !== "" && !normalizedPhone) {
      return NextResponse.json(
        {
          error:
            "صيغة رقم الهاتف غير صحيحة — أدخل رقماً جزائرياً مثل 0555123456",
        },
        { status: 400 }
      );
    }
    if (
      username !== undefined &&
      username !== "" &&
      (username.length < 3 || username.length > 30)
    ) {
      return NextResponse.json(
        { error: "اسم المستخدم يجب أن يكون بين 3 و 30 حرفاً" },
        { status: 400 }
      );
    }

    // ── بناء بيانات التحديث — الحقول المقدَّرة فقط (كما في المانح) ──
    const updateData: {
      firstName?: string | null;
      lastName?: string | null;
      phone?: string | null;
      username?: string | null;
    } = {};
    if (firstName !== undefined) updateData.firstName = firstName || null;
    if (lastName !== undefined) updateData.lastName = lastName || null;
    if (phone !== undefined) updateData.phone = normalizedPhone;
    if (username !== undefined) updateData.username = username || null;

    // ── فرادة اسم المستخدم (منقولة من مسار التسجيل في المانح) ──
    if (updateData.username && updateData.username !== user.username) {
      const existing = await db.user.findFirst({
        where: { username: updateData.username },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json(
          { error: "اسم المستخدم مستخدم مسبقاً" },
          { status: 409 }
        );
      }
    }

    // ── فرادة الهاتف (PHONE-UNIQUE v): نفس حارس اسم المستخدم —
    // منع التعارض قبل التحديث، مع صيد P2002 كشبكة أمان أخيرة
    // (سباق محتمل بين فحصنا والكتابة) بدل 500 خام. ──
    if (
      updateData.phone &&
      updateData.phone !== user.phone
    ) {
      const existingPhone = await db.user.findUnique({
        where: { phone: updateData.phone },
        select: { id: true },
      });
      if (existingPhone && existingPhone.id !== user.id) {
        return NextResponse.json(
          { error: "رقم الهاتف مرتبط بحساب آخر" },
          { status: 409 }
        );
      }
    }

    let updatedUser;
    try {
      updatedUser = await db.user.update({
        where: { id: user.id },
        data: updateData,
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2002"
      ) {
        return NextResponse.json(
          { error: "رقم الهاتف مرتبط بحساب آخر" },
          { status: 409 }
        );
      }
      throw e;
    }

    return NextResponse.json(profilePayload(updatedUser));
  } catch (e) {
    logger.error("api/auth/profile", "auth/profile PATCH error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء تحديث الملف الشخصي، يرجى المحاولة مرة أخرى" },
      { status: 500 }
    );
  }
}
