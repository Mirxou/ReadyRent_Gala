'use client';

// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Sovereign Auth Gate (Client-Side Route Guard)
// ═══════════════════════════════════════════════════════════════
//
// لماذا؟ التنقل داخل iframe المعاينة (chat.z.ai → *.space-z.ai):
// - لا يمكن إرسال Authorization header مع تنقل المستند،
// - ولا cookie (حجب ملفات ارتباط الطرف الثالث).
// لذلك الـ middleware يمرر طلبات iframe، وهذا المكوّن يتحقق
// من التوكن في localStorage ويوجّه غير المصرح لهم إلى /login.
//
// التحقق الحقيقي يبقى في API routes (getSessionFromRequest)؛
// هذا مجرد بوابة تجربة مستخدم وليس حاجز أمان.
// ═══════════════════════════════════════════════════════════════

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { getAccessToken } from '@/lib/token-store';
import { authApi } from '@/lib/api';

const PROTECTED_ROUTES = [
  '/dashboard', '/wallet', '/bookings', '/returns',
  '/verification', '/cart', '/checkout', '/disputes',
  '/social', '/trust-score', '/bundles', '/contracts',
  '/vendors/dashboard', '/products/create',
];

const ADMIN_ROUTES = ['/admin'];

function isProtectedPath(pathname: string): boolean {
  const protectedMatch = PROTECTED_ROUTES.some(
    r => pathname === r || pathname.startsWith(r + '/')
  );
  const adminMatch = ADMIN_ROUTES.some(r => pathname.startsWith(r));
  return protectedMatch || adminMatch;
}

export function SovereignAuthGate() {
  const pathname = usePathname();
  const router = useRouter();
  // Guard against double-firing during React strict-mode/dev remounts
  const checkingRef = useRef<string | null>(null);

  useEffect(() => {
    const path = pathname || '/';
    if (!isProtectedPath(path)) return;

    // Bearer channel active — API calls carry the token; nothing to gate.
    if (getAccessToken()) return;

    // No Bearer token: fall back to the cookie channel. If the session
    // cookie validates (same-origin/production), the user stays; otherwise
    // they are routed to /login with the original destination preserved.
    if (checkingRef.current === path) return;
    checkingRef.current = path;

    (async () => {
      try {
        // apiFetch (lib/api.ts) يعيد { data, status, meta } — ليست httpStatus.
        // كان الكود القديم يقرأ res.httpStatus (خاصية غير موجودة!) فكانت
        // undefined دائماً → كل زيارة لصفحة محمية بلا Bearer تحوّل إلى
        // /login حتى مع جلسة cookie صحيحة (حلقة إعادة التوجيه الشهيرة).
        const res = (await authApi.me()) as { status?: number } | null;
        const status = res?.status ?? 0;
        // status === 0 يعني فشلاً شبكياً داخل apiFetch (لا يرمي استثناء):
        // لا نقفل المستخدم خارجاً بسبب خلل اتصال عابر.
        // التحويل إلى /login فقط عند رفض قاطع (4xx) من الخادم.
        if (status >= 400) {
          router.replace(`/login?callbackUrl=${encodeURIComponent(path)}`);
        }
      } catch {
        // Network failure — don't lock the user out on a transport glitch
      } finally {
        checkingRef.current = null;
      }
    })();
  }, [pathname, router]);

  return null;
}
