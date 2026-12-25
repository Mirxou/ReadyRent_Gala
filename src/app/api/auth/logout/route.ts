import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage, bestEffort } from "@/lib/logger";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  hashSessionToken,
} from "@/lib/session";

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      const session = await db.session
        .findUnique({ where: { token: hashSessionToken(token) } })
        .catch(() => null);
      if (session) {
        await db.session.delete({ where: { id: session.id } }).catch(bestEffort("cleanup", "best-effort cleanup delete failed"));
      }
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE_NAME, "", sessionCookieOptions(0));
    return res;
  } catch (e) {
    logger.error("api/auth/logout", "logout error:", { error: errorMessage(e) });
    return NextResponse.json({ ok: true });
  }
}
