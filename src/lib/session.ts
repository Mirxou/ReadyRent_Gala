import { NextRequest } from "next/server";
import { createHash, randomBytes } from "crypto";
import { db } from "@/lib/db";
import { bestEffort } from "@/lib/logger";

/**
 * Reads the `sr_session` HttpOnly cookie, validates it against the DB,
 * and returns the full user record (or null).
 * Shared by all authenticated API routes.
 */
export const SESSION_COOKIE_NAME = "sr_session";

/**
 * SEC-DB-LEAK (P0-1): الرمز في الكوكي خام، وفي قاعدة البيانات بصمة
 * SHA-256 فقط — من يملك ملف القاعدة (تسريب/نسخة اختبار) لا يستطيع
 * إعادة بناء الكوكي من البصمة، بينما الاستعلام يظل فهرسياً O(1).
 * تغيير التخزين إلى البصمة يُبطل كل الجلسات القديمة المخزّنة خاماً
 * تلقائياً (لا تطابق لأي رمز قديم).
 */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** عمر الجلسة بالأيام — المصدر الوحيد (كان مكرراً ×4 في المسارات). */
export const SESSION_DAYS = 7;

/** فشل البحث عن الجلسة (انقطاع قاعدة البيانات) — مميّز عن «لا جلسة». */
export class SessionLookupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionLookupError";
  }
}

/**
 * إصدار جلسة لمستخدم: يولّد رمزاً خاماً ويخزّن بصمة SHA-256 فقط
 * (SEC-DB-LEAK P0-1) ويعيد الخام لضبط الكوكي. طقس واحد بدل تكرار
 * randomBytes→hash→create في كل مسار مصادقة.
 */
export async function issueSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
  );
  await db.session.create({
    data: { userId, token: hashSessionToken(token), expiresAt },
  });
  return token;
}

export async function getSessionUser(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  // فشل قاعدة البيانات ≠ «لا جلسة»: الخطأ يُرمى كـSessionLookupError ليحوله
  // بوابة auth-gate إلى 503 بدل 401 زائف يقدّم انقطاع القاعدة كتسجيل خروج.
  let session;
  try {
    session = await db.session.findUnique({
      where: { token: hashSessionToken(token) },
      select: {
        id: true,
        expiresAt: true,
        // إسقاط صادق: الحقول التسعة فقط + isActive كبوابة (يُفصل قبل العودة
        // أدناه) — لا passwordHash ولا أعمدة حساسة تسرَب إلى كائن الجلسة.
        user: { select: { isActive: true, ...SESSION_USER_SELECT } },
      },
    });
  } catch (e) {
    throw new SessionLookupError(
      e instanceof Error ? e.message : "session lookup failed"
    );
  }

  if (!session || session.expiresAt <= new Date() || !session.user.isActive) {
    if (session) {
      await db.session.delete({ where: { id: session.id } }).catch(bestEffort("cleanup", "best-effort cleanup delete failed"));
    }
    return null;
  }

  // فصل isActive عن الحقيل التسعة المعادة — كائن الجلسة مطابق للواجهة.
  const { isActive: _isActive, ...safeUser } = session.user;
  return safeUser;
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

/** إسقاط الحقول التسعة الآمنة — المصدر الوحيد للـselect في getSessionUser. */
export const SESSION_USER_SELECT = {
  id: true,
  email: true,
  username: true,
  firstName: true,
  lastName: true,
  role: true,
  trustScore: true,
  walletBalance: true,
  isVerified: true,
} as const;

/** شكل المستخدم في الجلسة — المصدر الوحيد (views/types.ts يعيد تصديره نوعياً فقط). */
export interface SessionUser {
  id: string;
  email: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
  trustScore: number;
  walletBalance: number;
  isVerified: boolean;
}

/** حقول الاستجابة العامة للمستخدم بعد المصادقة — كتلة واحدة بدل تكرار 9 حقول ×3 مسارات.
 *  walletBalance يقبل number|bigint (درع Phase L): على مخطط PG يصل bigint من Prisma
 *  والدرع الزمني (bigintReadGuard) يجعله number فعلياً — Number() هنا حسم النوع فقط. */
export function sessionUserPayload(
  user: Omit<SessionUser, "walletBalance"> & { walletBalance: number | bigint }
) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    trustScore: user.trustScore,
    walletBalance: Number(user.walletBalance),
    isVerified: user.isVerified,
  };
}
