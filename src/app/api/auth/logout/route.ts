import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("sr_session")?.value;
    if (token) {
      const session = await db.session
        .findUnique({ where: { token } })
        .catch(() => null);
      if (session) {
        await db.session.delete({ where: { id: session.id } }).catch(() => {});
      }
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set("sr_session", "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return res;
  } catch (e) {
    console.error("logout error:", e);
    return NextResponse.json({ ok: true });
  }
}
