import { NextRequest } from "next/server";
import { db } from "@/lib/db";

/**
 * Reads the `sr_session` HttpOnly cookie, validates it against the DB,
 * and returns the full user record (or null).
 * Shared by all authenticated API routes.
 */
export async function getSessionUser(req: NextRequest) {
  const token = req.cookies.get("sr_session")?.value;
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
