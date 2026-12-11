import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { checkCreateRateLimit, checkGeneralRateLimit, getClientIp } from "@/lib/rate-limiter";

/**
 * POST /api/analytics/events — تتبّع الأحداث { event, metadata? } (منقول من
 * _legacy_app/api/analytics/events مع تكييف التخزين). لا يوجد نموذج
 * AnalyticsEvent في prisma/schema.prisma، لذا يُخزَّن كل حدث صفّاً في
 * ActivityLog (التكييف المُوثَّق في agent-ctx/7-c-analytics-bridge.md):
 *   - action  = `analytics:<event>`
 *   - target  = JSON.stringify(metadata) أو null إن غاب
 *   - ip      = عنوان العميل، userId = صاحب الجلسة
 * بوابة الدخول كما في المانح تماماً: جلسة مطلوبة (401 بلا جلسة) بلا قيد
 * دور — أي مستخدم موثّق يمكنه تتبّع أحداثه. درع المعدّل:
 * checkCreateRateLimit (20/دقيقة/IP) على POST و checkGeneralRateLimit
 * (60/دقيقة/IP) على GET. حدود الحجم: الحدث ≤ 100 حرف، وmetadata مسلسلة
 * ≤ 2000 حرف.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    // درع الإنشاء (20 / دقيقة / IP)
    const rl = await checkCreateRateLimit(getClientIp(req));
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "عدد كبير من المحاولات — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "صيغة الطلب غير صالحة" },
        { status: 400 }
      );
    }

    const event = body.event;
    if (typeof event !== "string" || !event.trim()) {
      return NextResponse.json(
        { error: "نوع الحدث مطلوب" },
        { status: 400 }
      );
    }
    if (event.trim().length > 100) {
      return NextResponse.json(
        { error: "نوع الحدث طويل جداً — الحد الأقصى 100 حرف" },
        { status: 400 }
      );
    }

    const metadata = body.metadata;
    const serialized =
      metadata === undefined ? null : JSON.stringify(metadata);
    if (serialized !== null && serialized.length > 2000) {
      return NextResponse.json(
        { error: "بيانات الحدث كبيرة جداً — الحد الأقصى 2000 حرف" },
        { status: 400 }
      );
    }

    const row = await db.activityLog.create({
      data: {
        userId: user.id,
        action: `analytics:${event.trim()}`,
        target: serialized,
        ip: getClientIp(req),
      },
    });

    return NextResponse.json({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
    });
  } catch (e) {
    console.error("analytics events POST error:", e);
    return NextResponse.json(
      { error: "خطأ في تسجيل الحدث" },
      { status: 500 }
    );
  }
}

/**
 * GET /api/analytics/events?limit=50&event=... — أحداث التحليلات الخاصة
 * بمستخدم الجلسة (منقول من GET المانح مع تكييف البادئة): تُرجع فقط صفوف
 * ActivityLog التي تبدأ action فيها بـ `analytics:`، مع فكّ target
 * (JSON metadata) وإرجاع الاسم بعد البادئة. limit بين 1 و200 (افتراضي 50).
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }

    const rl = await checkGeneralRateLimit(getClientIp(req));
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "عدد كبير من المحاولات — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const limit = Math.min(
      Math.max(parseInt(searchParams.get("limit") || "50", 10) || 50, 1),
      200
    );
    const event = searchParams.get("event");

    const where: { userId: string; action: { startsWith: string } } = {
      userId: user.id,
      action: { startsWith: "analytics:" },
    };
    if (event) {
      where.action = { startsWith: `analytics:${event}` };
    }

    const [events, total] = await Promise.all([
      db.activityLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      db.activityLog.count({
        where: { userId: user.id, action: { startsWith: "analytics:" } },
      }),
    ]);

    return NextResponse.json({
      events: events.map((e) => ({
        id: e.id,
        event: e.action.slice("analytics:".length),
        metadata: parseMetadata(e.target),
        createdAt: e.createdAt.toISOString(),
      })),
      total,
    });
  } catch (e) {
    console.error("analytics events GET error:", e);
    return NextResponse.json(
      { error: "خطأ في جلب الأحداث" },
      { status: 500 }
    );
  }
}

/** يفكّ حقل target كسلسلة JSON — أو null إن غاب/لم يُفكّ */
function parseMetadata(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
