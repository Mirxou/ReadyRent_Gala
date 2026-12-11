import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

/**
 * GET /api/admin/staff — قائمة حسابات الطاقم (منقول من النسخة القديمة).
 * "الطاقم" هنا = كل حساب غير زبون وفق شرط المانح (admin/staff/vendor/
 * manager/support/delivery — الأدوار الموجودة في هذه القاعدة). الدخول
 * للمدير فقط، مع مرشّح دور اختياري ?role= ضمن نفس الطاقم.
 */
const STAFF_ROLES = ["admin", "staff", "vendor", "manager", "support", "delivery"];

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (user.role !== "admin") {
      return NextResponse.json(
        { error: "هذه الواجهة مخصّصة للمدير" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const roleParam = (searchParams.get("role") ?? "").trim();

    const where: { role: { in: string[] } | string } = { role: { in: STAFF_ROLES } };
    if (roleParam && roleParam !== "all") {
      if (!STAFF_ROLES.includes(roleParam)) {
        return NextResponse.json({ error: "دور غير صالح" }, { status: 400 });
      }
      where.role = roleParam;
    }

    const users = await db.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        isVerified: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    return NextResponse.json({
      staff: users.map((u) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        role: u.role,
        isVerified: u.isVerified,
        createdAt: u.createdAt.toISOString(),
      })),
      total: users.length,
    });
  } catch (e) {
    console.error("admin staff GET error:", e);
    return NextResponse.json(
      { error: "تعذّر جلب حسابات الطاقم" },
      { status: 500 }
    );
  }
}
