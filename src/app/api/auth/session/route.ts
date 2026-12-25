import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { getSessionUser, sessionUserPayload } from "@/lib/session";

/**
 * GET /api/auth/session — من يوجد؟ مسار واحد يستعمل getSessionUser
 * (المنطق الوحيد: التحقق ضد القاعدة + إبطال المنتهية) وحمولة
 * sessionUserPayload المشتركة — لا إعادة تنفيذ مزدوجة للمسار.
 */
export async function GET(req: NextRequest) {
  try {
    // جلسة اختيارية (مسار عام) — خارج البوابة الإلزامية.
    // استثناء موثق لعقد انقطاع الجلسة (503): الوضع الزائر هنا خيار
    // توافر مقصود — إقلاع القوقعة لا يُعطَّل بانقطاع القاعدة (الكتاب
    // يعمل دون جلسة أصلاً)، فالانقطاع يظهر ضيفاً لا عطلاً.
    const user = await getSessionUser(req);
    return NextResponse.json({ user: user ? sessionUserPayload(user) : null });
  } catch (e) {
    logger.error("api/auth/session", "session error:", { error: errorMessage(e) });
    return NextResponse.json({ user: null });
  }
}
