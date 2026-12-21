import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { getSessionUser, sessionUserPayload } from "@/lib/session";

/**
 * GET /api/auth/session — من يوجد؟ مسار واحد يستعمل getSessionUser
 * (المنطق الوحيد: التحقق ضد القاعدة + إبطال المنتهية) وحمولة
 * sessionUserPayload المشتركة — لا إعادة تنفيذ مزدوجة للمسار.
 */
export async function GET(req: NextRequest) {
  try {
    // جلسة اختيارية (مسار عام) — خارج البوابة الإلزامية
    const user = await getSessionUser(req);
    return NextResponse.json({ user: user ? sessionUserPayload(user) : null });
  } catch (e) {
    logger.error("api/auth/session", "session error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ user: null });
  }
}
