import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { STAFF_ROLES } from "@/lib/roles";
// PHASE-I1: بحث غير حسّاس لحالة الأحرف على كل موفّر (SQLite/PG)
import { ciContains } from "@/lib/db-search";
/**
 * GET /api/admin/users — قائمة المستخدمين (منقول من النسخة القديمة).
 * الدخول محصور بـ admin/staff. بحث اختياري ?q= (بريد/اسم مستخدم/اسم/لقب)
 * + مرشّح دور ?role=، الأحدث أولاً، سقف 100 صف (بدون ترقيم صفحات —
 * نسخة الجسر تعرض الطابور الأخير فقط).
 */
export async function GET(req: NextRequest) {
  try {
    const gate = await requireRole(req, ...STAFF_ROLES);
    if (!gate.ok) return gate.response;
    void gate.user; // البوابة وحدها كافية — لا استخدام للدور هنا

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") ?? "").trim(); // المفردات الموحّدة: q فقط
    const role = (searchParams.get("role") ?? "").trim();

    const where: Prisma.UserWhereInput = {};
    if (q) {
      where.OR = [
        { email: ciContains(q) },
        { username: ciContains(q) },
        { firstName: ciContains(q) },
        { lastName: ciContains(q) },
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
    logger.error("api/admin/users", "admin users GET error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر جلب المستخدمين" },
      { status: 500 }
    );
  }
}
