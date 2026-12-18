import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { SESSION_COOKIE_NAME, hashSessionToken } from "@/lib/session";

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!token) {
      return NextResponse.json({ user: null });
    }

    const session = await db.session.findUnique({
      where: { token: hashSessionToken(token) },
      include: { user: true },
    });

    if (!session || session.expiresAt <= new Date() || !session.user.isActive) {
      if (session) {
        await db.session
          .delete({ where: { id: session.id } })
          .catch(() => {});
      }
      return NextResponse.json({ user: null });
    }

    const u = session.user;
    return NextResponse.json({
      user: {
        id: u.id,
        email: u.email,
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        trustScore: u.trustScore,
        walletBalance: u.walletBalance,
        isVerified: u.isVerified,
      },
    });
  } catch (e) {
    console.error("session error:", e);
    return NextResponse.json({ user: null });
  }
}
