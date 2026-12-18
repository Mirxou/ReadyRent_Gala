import { NextResponse } from "next/server";
import { db } from "@/lib/db";

/**
 * GET /api/health — فحص الصحة (منقول من المانح القديم).
 * يعتمد عليه dev-watchdog.sh كل 60 ثانية و healthcheck في Dockerfile.
 *
 * SEC-HEALTH (P0-3): SELECT 1 وحده يكذب — نجاحه لا يعني أن المخطط
 * موجود (volume فارغ في أول إقلاع Docker يظل «أخضر» بينما كل استعلام
 * تطبيق يفشل بـ table does not exist). الآن نلمس جدولاً حقيقياً
 * من المخطط؛ غياب الجداول = 503 فوراً.
 */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    // لمس مخطط فعلي — يفشل إن لم يُطبَّق prisma db push بعد
    await db.$queryRaw`SELECT COUNT(*) FROM "users" LIMIT 1`;
    return NextResponse.json({
      status: "ok",
      database: "connected",
      schema: "ok",
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { status: "degraded", database: "schema_or_connection_error" },
      { status: 503 }
    );
  }
}
