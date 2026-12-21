import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";

/**
 * GET /api/admin/users — قائمة المستخدمين (منقول من النسخة القديمة).
 * الدخول محصور بـ admin/staff. بحث اختياري ?q= (بريد/اسم مستخدم/اسم/لقب)
 * + مرشّح دور ?role=، الأحدث أولاً، سقف 100 صف (بدون ترقيم صفحات —
 * نسخة الجسر تعرض الطابور الأخير فقط).
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!isStaff(user.role)) {
      return NextResponse.json(
        { error: "هذه الواجهة مخصّصة للإدارة" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") ?? "").trim(); // المفردات الموحّدة: q فقط
    const role = (searchParams.get("role") ?? "").trim();

    const where: Prisma.UserWhereInput = {};
    if (q) {
      where.OR = [
        { email: { contains: q } },
        { username: { contains: q } },
        { firstName: { contains: q } },
        { lastName: { contains: q } },
      ];
    }
    if (role) {
      where.role = role;
    }

    const [users, total] = await Promise.all([
      db.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          username: true,
          firstName: true,
          lastName: true,
          role: true,
          trustScore: true,
          walletBalance: true,
          isActive: true,
          isVerified: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      db.user.count({ where }),
    ]);

    return NextResponse.json({
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        trustScore: u.trustScore,
        walletBalance: u.walletBalance,
        isActive: u.isActive,
        isVerified: u.isVerified,
        createdAt: u.createdAt.toISOString(),
      })),
      total,
    });
  } catch (e) {
    logger.error("api/api/admin/users", "admin users GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر جلب المستخدمين" },
      { status: 500 }
    );
  }
}
