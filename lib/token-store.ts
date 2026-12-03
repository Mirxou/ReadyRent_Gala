// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Access Token Store (Client-Side)
// ═══════════════════════════════════════════════════════════════
//
// لماذا هذا المخزن موجود أصلاً؟
// - في بيئة المعاينة (iframe عبر النطاقات مثل chat.z.ai / *.space-z.ai)
//   المتصفح يحجب ملفات ارتباط الطرف الثالث (SameSite=Lax cookie).
// - لذلك نستخدم "المسار المزدوج": Bearer token + HttpOnly cookie معاً.
// - نفس بيئة الإنتاج (same-origin) تستمر في استخدام الـ cookie؛
//   والتوكن هنا مسار احتياطي للمعاينة داخل iframe فقط.
// - التوكن موقع/مُوقَّع من الخادم (HMAC session token) ويُتحقق منه
//   في كل طلب API عبر getSessionFromRequest() — ليس ثقة عمياء.
// ═══════════════════════════════════════════════════════════════

const TOKEN_KEY = 'st-access-token';

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAccessToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage unavailable (private mode etc.) — cookie path still active
  }
}

export function clearAccessToken(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore
  }
}

// ──── Auth-aware fetch wrapper ────
// Direct fetch() calls on pages (cart, wallet, admin...) previously relied
// ONLY on the session cookie — which is blocked in cross-origin preview
// iframes. This wrapper attaches the Bearer token (when present) with
// fetch-compatible arguments, so page-level data calls authenticate in the
// iframe exactly like the sovereign-client / apiFetch layers do.
export async function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const accessToken = getAccessToken();

  if (!accessToken || (init?.headers && hasAuthorizationHeader(init.headers))) {
    return fetch(input, init);
  }

  const headers = new Headers(init?.headers || undefined);
  headers.set('Authorization', `Bearer ${accessToken}`);

  return fetch(input, { ...init, headers, credentials: init?.credentials ?? 'include' });
}

function hasAuthorizationHeader(headers: HeadersInit): boolean {
  const h = new Headers(headers);
  return h.has('Authorization') || h.has('authorization');
}
