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
        const res = await authApi.me();
        const httpStatus = (res as { httpStatus?: number } | null)?.httpStatus;
        if (httpStatus === undefined || httpStatus >= 400) {
          // Neither channel authenticates → send to login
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
