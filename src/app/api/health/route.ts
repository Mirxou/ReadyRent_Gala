import { NextResponse } from "next/server";
import { db } from "@/lib/db";

/**
 * GET /api/health — فحص الصحة (منقول من المانح القديم).
 * يعتمد عليه dev-watchdog.sh كل 60 ثانية؛ 200 = حيّ، 503 = تعطّل قاعدة البيانات.
 */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { status: "degraded", database: "disconnected" },
      { status: 503 }
    );
  }
}
