import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * ═══════════════════════════════════════════════════════════════
 * STANDARD.Rent — Auth Profile API Route (مهمة 7-a)
 * GET  /api/auth/profile — جلب الملف الشخصي الكامل للمستخدم الحالي
 * PUT  /api/auth/profile — تحديث الملف الشخصي (الاسم/الهاتف/اسم المستخدم)
 * ═══════════════════════════════════════════════════════════════
 * منقول من _legacy_app/api/auth/profile/route.ts مع التكييف:
 * - المغلف {success, data} ← JSON مجرّد (بلا مغلف) وأخطاء عربية
 * - getSessionFromRequest ← getSessionUser
 * - logger ← console.error
 * - حقول المخطط الجديد (SQLite): لا مدينة/تفضيلات/سمة — الحقول القابلة
 *   للتحديث فقط: firstName/lastName/phone/username (وقواعد التحقق من
 *   مانح التبرع: الأسماء ≤100، الهاتف ≤20، اسم المستخدم 3–30 + فرادة)
 * - تحقق فرادة اسم المستخدم منقولة من مسار التسجيل في المانح
 *   (USERNAME_EXISTS ← رسالة عربية بحالة 409)
 */

/** شكل حمولة الملف الشخصي — نفس الشكل في GET و PUT (التواريخ ISO) */
function profilePayload(user: {
  id: string;
  email: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  role: string;
  trustScore: number;
  walletBalance: number;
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
    walletBalance: user.walletBalance,
    isVerified: user.isVerified,
    is2FaEnabled: user.is2FaEnabled,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: "لم يتم العثور على جلسة صالحة" },
        { status: 401 }
      );
    }
    return NextResponse.json(profilePayload(user));
  } catch (e) {
    console.error("auth/profile GET error:", e);
    return NextResponse.json(
      { error: "حدث خطأ داخلي في الخادم" },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json(
        { error: "يجب تسجيل الدخول لتحديث الملف الشخصي" },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const b = body as Record<string, unknown>;

    // ── استخراج الحقول (camelCase أو snake_case كما في المانح) ──
    const firstName =
      typeof b.firstName === "string" ? b.firstName.trim() : undefined;
    const lastName =
      typeof b.lastName === "string" ? b.lastName.trim() : undefined;
    const phone = typeof b.phone === "string" ? b.phone.trim() : undefined;
    const username =
      typeof b.username === "string" ? b.username.trim() : undefined;

    // ── قواعد التحقق من المانح (registerSchema في lib/validators.ts) ──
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
    if (phone !== undefined) updateData.phone = phone || null;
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

    const updatedUser = await db.user.update({
      where: { id: user.id },
      data: updateData,
    });

    return NextResponse.json(profilePayload(updatedUser));
  } catch (e) {
    console.error("auth/profile PUT error:", e);
    return NextResponse.json(
      { error: "حدث خطأ أثناء تحديث الملف الشخصي، يرجى المحاولة مرة أخرى" },
      { status: 500 }
    );
  }
}
