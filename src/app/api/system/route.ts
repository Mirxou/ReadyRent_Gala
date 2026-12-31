import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { optionalSession } from "@/lib/auth-gate";
import { isStaff, isAdmin } from "@/lib/roles";
import { maskAuditAction } from "@/lib/audit-masking";

/**
 * GET /api/system — نبض النظام: صحة + سجل التدقيق + الإيرادات
 *
 * SEC-VICTORY (H-1): كان المسار عاماً بالكامل يكشف الإيرادات المالية
 * وسجل التدقيق (بما فيه هاشات رموز إعادة التعيين) لأي زائر مجهول،
 * وكان قناة إحصاء بريدات مسجلة عبر رصد ظهور reset_token في السجل.
 * التقسيم الجديد:
 *   - المربعات العامة (أعضاء/منتجات/حجوزات/نزاعات/تزكيات/فروع) تبقى
 *     عامة — إشارات ثقة تسويقية لا حساسية مالية فيها.
 *   - الإيرادات (totalRevenue/revenueBySource/الصفوف) وسجل التدقيق:
 *     حصراً لدور admin عبر جلسة.
 *   - أي سجل reset_token يُعرض للإدارة يُقنَّع (لا يغادر الخادم كاملاً).
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const withAudit = searchParams.get("audit") === "1";

    // جلسة اختيارية عبر البوابة — انقطاع القاعدة 503 صادق (لا ضيف وهمي)
    // المربعات العامة للجميع؛ الإيرادات/سجل التدقيق تُضيَّق لاحقاً بدور admin/staff
    const gate = await optionalSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;
    const isAdminViewer = isAdmin(user?.role);

    // مصفوفة الإيرادات الفارغة لغير الإدارة — بنوع صفوف Prisma الدقيق
    const emptyRevenue: Awaited<ReturnType<typeof db.platformRevenue.findMany>> = [];

    // VICTORY-V3: صفوف العرض (آخر 12 حركة) منفصلة عن التجميع الكلي —
    // سابقاً كان totalRevenue يُحسب من آخر 12 صفاً فقط فتظهر للإدارة
    // أرقاماً جزئية (مثل 7,700 بدل 47,038 عمولات) وكأنها الإجمالي.
    const [users, products, bookings, disputes, vouches, revenueRows, revenueTotals, branches] =
      await Promise.all([
        db.user.count(),
        db.product.count(),
        db.booking.count(),
        db.dispute.count(),
        db.socialVouch.count(),
        isAdminViewer
          ? db.platformRevenue.findMany({ orderBy: { createdAt: "desc" }, take: 12 })
          : Promise.resolve(emptyRevenue),
        isAdminViewer
          ? db.platformRevenue.groupBy({ by: ["source"], _sum: { amount: true } })
          : Promise.resolve([] as { source: string; _sum: { amount: number | bigint | null } }[]),
        db.branch.count(),
      ]);

    const sourceSum = (src: string): number =>
      Number(revenueTotals.find((t) => t.source === src)?._sum.amount ?? 0); // Number(): درع Phase L (bigint على PG)
    const totalRevenue = revenueTotals.reduce(
      (sum, t) => sum + Number(t._sum.amount ?? 0),
      0
    );
    const revenueBySource = {
      commission: sourceSum("commission"),
      subscription: sourceSum("subscription"),
      insurance: sourceSum("insurance"),
    };

    // AUDIT-THRESHOLD: staff sees the audit here exactly as in /api/admin/activity-logs
    // (was admin-only, rendering a silent-empty "no activity" lie for an audience
    // allowed the full log). Revenue stays admin-only: explicit lock UI, not silence.
    let audit: { id: string; action: string; target: string | null; createdAt: string }[] =
      [];
    if (withAudit && isStaff(user?.role)) {
      const logs = await db.activityLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 15,
      });
      audit = logs.map((l) => ({
        id: l.id,
        // تقنيع هاشات رموز إعادة التعيين — لا تغادر الخادم كاملة أبداً
        action: maskAuditAction(l.action),
        target: l.target,
        createdAt: l.createdAt.toISOString(),
      }));
    }

    return NextResponse.json({
      stats: {
        users,
        products,
        bookings,
        disputes,
        vouches,
        branches,
        // الإيرادات للإدارة فقط — غير المكوَّن يراها صفرية
        ...(isAdminViewer ? { totalRevenue, revenueBySource } : {}),
        uptimeLabel: "نشط — الجزائر (UTC+1)",
      },
      revenue: isAdminViewer
        ? revenueRows.map((r) => ({
            id: r.id,
            source: r.source,
            amount: r.amount,
            rate: r.rate,
            note: r.note,
            createdAt: r.createdAt.toISOString(),
          }))
        : [],
      audit,
    });
  } catch (e) {
    logger.error("api/system", "system error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر جسّ نبض النظام — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
