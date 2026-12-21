// ═══════════════════════════════════════════════════════════════
// STANDARD — بوابة المصادقة/الدور الموحدة (المصدر الوحيد)
// استُحدثت بموجة W27: جلسة+دور كانت منسوخة يدوياً عبر ~74 مساراً —
// البوابة هنا باتحاد مفصول واحد ({ ok, user } | { ok, response })،
// والهجرة تزحف: كل موجة تعيد توصيل ما تلمسه، وrequireVendor (kyb)
// غلاف رقيق فوقها. session.ts يبقى خالياً من طبقة HTTP (فصل الطبقات).
// ═══════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";

type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;

export type GateResult =
  | { ok: true; user: SessionUser }
  | { ok: false; response: NextResponse };

/** جلسة + دور — الرفض المبكر الموحد: 401 بلا جلسة، 403 بلا دور. */
export async function requireRole(
  req: NextRequest,
  ...roles: readonly string[]
): Promise<GateResult> {
  const user = await getSessionUser(req);
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "غير مصرّح" }, { status: 401 }) };
  }
  if (!roles.includes(user.role)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "صلاحية غير كافية لهذا الإجراء" }, { status: 403 }),
    };
  }
  return { ok: true, user };
}

/** جلسة فقط (بلا تحقق دور) — لمسارات «بيانات المُصادَق نفسه» وبوابات
 *  المورد لكل-سجل (resolveBookingAccess وما شابه) حيث يضيّق المنطق
 *  اللاحق الوصول فعلياً. 401 بلا جلسة وحده الرفض هنا. */
export async function requireSession(req: NextRequest): Promise<GateResult> {
  const user = await getSessionUser(req);
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "غير مصرّح" }, { status: 401 }) };
  }
  return { ok: true, user };
}
