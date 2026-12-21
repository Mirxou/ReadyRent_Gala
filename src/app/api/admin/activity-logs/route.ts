import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { isStaff } from "@/lib/roles";
import { maskAuditAction } from "@/lib/audit-masking";

/**
 * GET /api/admin/activity-logs — سجل النشاط (منقول من النسخة القديمة).
 * الدخول محصور بـ admin/staff. الأحدث أولاً بسقف 100 مع مرشّح إجراء
 * اختياري ?action= — الاسم البارز للفاعل مشتق من سجل المستخدم كما
 * في المانح (email/username).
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
    const parsedLimit = parseInt(searchParams.get("limit") ?? "100", 10);
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, 200)
        : 100;
    const actionFilter = (searchParams.get("action") ?? "").trim();

    const where: { action?: string } = {};
    if (actionFilter && actionFilter !== "all") where.action = actionFilter;

    const [logs, total] = await Promise.all([
      db.activityLog.findMany({
        where,
        include: {
          user: { select: { id: true, email: true, username: true } },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      db.activityLog.count({ where }),
    ]);

    return NextResponse.json({
      logs: logs.map((log) => {
        // سياسة التقنيع الموحّدة — هاشات reset_token لا تغادر الخادم أبداً
        const action = maskAuditAction(log.action);
        return {
          id: log.id,
          userEmail: log.user?.email ?? "نظام",
          userName: log.user?.username ?? null,
          action,
          target: log.target,
          description: log.target ? `${action} — ${log.target}` : action,
          ip: log.ip ?? "",
          createdAt: log.createdAt.toISOString(),
        };
      }),
      total,
    });
  } catch (e) {
    logger.error("api/api/admin/activity-logs", "admin activity-logs GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر جلب سجل النشاط" },
      { status: 500 }
    );
  }
}
