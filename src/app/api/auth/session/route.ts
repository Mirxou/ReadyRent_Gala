import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, sessionUserPayload } from "@/lib/session";

/**
 * GET /api/auth/session — من يوجد؟ مسار واحد يستعمل getSessionUser
 * (المنطق الوحيد: التحقق ضد القاعدة + إبطال المنتهية) وحمولة
 * sessionUserPayload المشتركة — لا إعادة تنفيذ مزدوجة للمسار.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    return NextResponse.json({ user: user ? sessionUserPayload(user) : null });
  } catch (e) {
    console.error("session error:", e);
    return NextResponse.json({ user: null });
  }
}
