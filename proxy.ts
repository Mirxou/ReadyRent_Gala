// NOTE: Next.js 16 middleware lives in `proxy.ts` (successor to `middleware.ts`).
// See: https://nextjs.org/docs/messages/middleware-to-proxy
//
// ════════════════════════════════════════════════════════════════
// STANDARD.Rent — Proxy Middleware (Auth Gate)
// ════════════════════════════════════════════════════════════════
//
// المسارات المحمية: /panel, /wallet, /bookings, /returns,
//                   /verification, /cart, /checkout, /disputes,
//                   /social, /trust-score, /bundles, /contracts,
//                   /vendors/dashboard, /products/create
// المسارات الإدارية:  /admin
//
// آلية العمل:
// 1. التحقق من وجود session_token (cookie أو Authorization header)
// 2. إذا غائب → إعادة توجيه لصفحة الدخول — إستثناء: تنقلات iframe
//    (Sec-Fetch-Dest: iframe داخل معاينة chat.z.ai) لا تحمل Bearer
//    header ولا cookie (حجب الطرف الثالث)، فتُمرَّر للمكوّن
//    SovereignAuthGate الذي يتحقق من التوكن في localStorage.
// 3. التحقق الكامل (HMAC + دور المستخدم) يتم في كل API route
//    عبر getSessionFromRequest() من auth-server.ts
// ════════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from 'next/server';

// ──── Route Definitions ────
const PROTECTED_ROUTES = [
  '/panel', '/wallet', '/bookings', '/returns',
  '/verification', '/cart', '/checkout', '/disputes',
  '/social', '/trust-score', '/bundles', '/contracts',
  '/vendors/dashboard', '/products/create',
];

const ADMIN_ROUTES = ['/admin'];

// API routes that skip the middleware gate (they do their own auth)
const API_ROUTE_PREFIX = '/api/';

// Static/auth routes that should never be gated
// NOTE: /products is public BUT /products/create is in PROTECTED_ROUTES
// The protected check runs AFTER public check, so we must exclude
// /products/create from the public blanket match.
const PUBLIC_ROUTES = ['/', '/login', '/register', '/forgot-password',
  '/products', '/services', '/artisans', '/blog', '/about',
  '/privacy', '/insurance', '/contact'];

// Routes that must NOT be treated as public even if they
// share a prefix with a PUBLIC_ROUTES entry.
const PROTECTED_OVERRIDES = ['/products/create'];

function extractToken(request: NextRequest): string | null {
  // 1. Authorization: Bearer <token>
  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  // 2. Cookie: session_token=<token> OR __Host-session_token=<token>
  // P2-36 fix: support both dev (session_token) and prod (__Host-session_token) names
  const cookie = request.cookies.get('session_token') || request.cookies.get('__Host-session_token') || request.cookies.get('sr_session');
  return cookie?.value || null;
}

// Cross-origin preview iframes (chat.z.ai → *.space-z.ai) can neither set
// nor send the SameSite=Lax session cookie, and document navigations can't
// attach an Authorization header. For those requests the token lives in
// localStorage and SovereignAuthGate (client component in app/layout.tsx)
// performs the redirect instead of this middleware.
//
// RSC client-router fetches (header RSC:1 / Next-Router-Prefetch) suffer the
// same cookie-less fate inside those iframes — a 307 to /login here would
// bounce the client router right back to the login page even with a valid
// localStorage Bearer token. Pass them through; SovereignAuthGate gates them
// client-side. (Verified failure mode: middleware 307 on RSC fetch → router
// renders /login → «نفس الخطأ لا يظهر شيء عند تسجيل الدخول».)
function isIframeNavigation(request: NextRequest): boolean {
  // Hard navigation issued from inside the preview iframe
  if (request.headers.get('sec-fetch-dest') === 'iframe') return true;
  // Client-side router fetches (RSC payload / prefetch)
  if (request.headers.get('rsc') === '1') return true;
  if (request.headers.get('next-router-prefetch') === '1') return true;
  return false;
}

function isPublicPath(pathname: string): boolean {
  // Protected overrides take precedence over public prefixes
  if (PROTECTED_OVERRIDES.some(r => pathname.startsWith(r))) {
    return false;
  }
  // Exact matches for known public pages
  if (PUBLIC_ROUTES.some(r => pathname === r || pathname.startsWith(r + '/'))) {
    return true;
  }
  // All API routes handle their own auth
  if (pathname.startsWith(API_ROUTE_PREFIX)) {
    return true;
  }
  // Static assets
  if (pathname.startsWith('/_next') || pathname.startsWith('/icons') || pathname === '/favicon.ico') {
    return true;
  }
  return false;
}

<<<<<<<< HEAD:_legacy_app/middleware.ts.legacy
// Client-router (RSC) fetch detection: Next 16 hides the internal 'RSC'
// header and the '?_rsc' query from the middleware view entirely (verified
// empirically — request.headers.get('rsc') is always null, even when the
// browser sends it). The one reliable discriminator left is Sec-Fetch-Dest:
//   - hard navigation  → 'document' (top-level) / 'iframe' (preview embed)
//   - client router fetch()/prefetch → 'empty'
// dest='empty' requests are the exact window where a cookie-less preview
// iframe does client-side navigation to a protected route — a 307 here
// bounces the router straight back to /login even with a valid localStorage
// Bearer token. Pass them through; SovereignAuthGate gates client-side.
function isClientRouterFetch(request: NextRequest): boolean {
  return request.headers.get('sec-fetch-dest') === 'empty';
}

export function middleware(request: NextRequest) {
========
export function proxy(request: NextRequest) {
>>>>>>>> origin/kilo/dark-willow-hzw:proxy.ts
  const { pathname } = request.nextUrl;

  // Skip public routes and API routes (API handles own auth)
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = extractToken(request);

  // ──── Admin Routes: require session ────
  if (ADMIN_ROUTES.some(route => pathname.startsWith(route))) {
    if (!token) {
      if (isIframeNavigation(request) || isClientRouterFetch(request)) {
        // Token may live in localStorage (Bearer channel) — the client-side
        // SovereignAuthGate will redirect if it isn't actually there.
        return NextResponse.next();
      }
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('callbackUrl', pathname);
      return NextResponse.redirect(loginUrl);
    }
    // Token exists — let the admin API routes verify role
    return NextResponse.next();
  }

  // ──── Protected Routes: require session ────
  if (PROTECTED_ROUTES.some(route => pathname.startsWith(route))) {
    if (!token) {
      if (isIframeNavigation(request) || isClientRouterFetch(request)) {
        // Token may live in localStorage (Bearer channel) — the client-side
        // SovereignAuthGate will redirect if it isn't actually there.
        return NextResponse.next();
      }
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('callbackUrl', pathname);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  // Default: allow
  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public files (images, etc.)
     */
    '/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
