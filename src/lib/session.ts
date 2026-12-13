import { NextRequest } from "next/server";
import { db } from "@/lib/db";

/**
 * Reads the `sr_session` HttpOnly cookie, validates it against the DB,
 * and returns the full user record (or null).
 * Shared by all authenticated API routes.
 */
export const SESSION_COOKIE_NAME = "sr_session";

export async function getSessionUser(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const session = await db.session
    .findUnique({
      where: { token },
      include: { user: true },
    })
    .catch(() => null);

  if (!session || session.expiresAt <= new Date() || !session.user.isActive) {
    if (session) {
      await db.session.delete({ where: { id: session.id } }).catch(() => {});
    }
    return null;
  }

  return session.user;
}

/**
 * خيارات كوكي الجلسة — متطابقة مع سياسة كوكيز NextAuth.js الرسمية
 * (defaultCookies): httpOnly + sameSite lax + path / + secure في
 * الإنتاج (HTTPS). المصدر: nextauthjs/next-auth v4 — src/core/lib/cookie.ts.
 */
export function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
    secure: process.env.NODE_ENV === "production",
  };
}

/** Safely parses a JSON array column stored as a JSON string. */
export function parseJsonArray(raw: string | null | undefined): unknown[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
