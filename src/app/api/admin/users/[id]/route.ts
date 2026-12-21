import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-gate";
import { checkAdminMutationRateLimit, getClientIp } from "@/lib/rate-limiter";

/**
 * PATCH /api/admin/users/[id] — تعديل مستخدم (منقول من النسخة القديمة).
 * هنا: للمدير admin فقط (أضيق من المانح الذي سمح بـ staff أيضاً) مع
 * محدد معدل تعديلات المدير. الحقول المسموحة (طاقم المانح + trustScore):
 * role | isActive | isVerified | trustScore (camelCase فقط — عرف البيت كما في bookings/[id]).
 * حارس: لا يمكن للمدير تخفيض دور نفسه أو تعطيل حسابه (منطق المانح
 * موسّعاً بالحظر على التعطيل الذاتي). يُسجَّل سجل نشاط عربي يصف التغيير
 * ويُخطَر المستخدم المتأثر عند تغيير الدور.
 */

import { isRole } from "@/lib/roles";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireRole(req, "admin");
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const rateCheck = await checkAdminMutationRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "عمليات تعديل كثيرة — تباطأ قليلاً" },
        { status: 429 }
      );
    }

    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const b = body as Record<string, unknown>;

    const isActive = typeof b.isActive === "boolean" ? b.isActive : undefined;
    const isVerified = typeof b.isVerified === "boolean" ? b.isVerified : undefined;
    const trustScore =
      typeof b.trustScore === "number" && Number.isInteger(b.trustScore)
        ? b.trustScore
        : undefined;
    const role =
      typeof b.role === "string" && isRole(b.role) ? b.role : undefined;

    if (
      role === undefined &&
      isActive === undefined &&
      isVerified === undefined &&
      trustScore === undefined
    ) {
      return NextResponse.json(
        { error: "لا توجد حقول قابلة للتعديل في الطلب" },
        { status: 400 }
      );
    }

    // ── حارس: لا تخفيض دور الذات ولا تعطيلها ──
    if (id === user.id && (role !== undefined || isActive === false)) {
      return NextResponse.json(
        { error: "لا يمكنك تغيير دورك أو تعطيل حسابك" },
        { status: 400 }
      );
    }

    const target = await db.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true, isActive: true },
    });
    if (!target) {
      return NextResponse.json(
        { error: "المستخدم غير موجود" },
        { status: 404 }
      );
    }

    const updated = await db.user.update({
      where: { id },
      data: {
        ...(role !== undefined ? { role } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
        ...(isVerified !== undefined ? { isVerified } : {}),
        ...(trustScore !== undefined
          ? { trustScore: Math.max(0, Math.min(100, trustScore)) }
          : {}),
      },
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
    });

    // ── سجل النشاط: وصف عربي للتغيير ──
    const changes: string[] = [];
    if (role !== undefined && role !== target.role) {
      changes.push(`الدور ${target.role} ← ${role}`);
    }
    if (isActive !== undefined && isActive !== target.isActive) {
      changes.push(isActive ? "تنشيط الحساب" : "تعطيل الحساب");
    }
    if (isVerified !== undefined) {
      changes.push(isVerified ? "توثيق الحساب" : "إلغاء توثيق الحساب");
    }
    if (trustScore !== undefined) {
      changes.push(`درجة الثقة ← ${trustScore}`);
    }
    await db.activityLog
      .create({
        data: {
          userId: user.id,
          action: "admin_update_user",
          target: changes.length
            ? `user:${id} (${changes.join(" · ")})`
            : `user:${id}`,
          ip: getClientIp(req),
        },
      })
      .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));

    // ── إشعار المستخدم المتأثر عند تغيير الدور ──
    if (role !== undefined && role !== target.role) {
      await db.notification
        .create({
          data: {
            userId: target.id,
            type: "system",
            title: "تحديث دورك في المنصة",
            message: `تم تحديث دورك من «${target.role}» إلى «${role}» بواسطة إدارة المنصة.`,
          },
        })
        .catch((e) => logger.error("side-effect", "best-effort state update failed", { error: e instanceof Error ? e.message : String(e) }));
    }

    return NextResponse.json({
      user: {
        id: updated.id,
        email: updated.email,
        username: updated.username,
        firstName: updated.firstName,
        lastName: updated.lastName,
        role: updated.role,
        trustScore: updated.trustScore,
        walletBalance: updated.walletBalance,
        isActive: updated.isActive,
        isVerified: updated.isVerified,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (e) {
    logger.error("api/admin/users/[id]", "admin user PATCH error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحديث المستخدم" },
      { status: 500 }
    );
  }
}
