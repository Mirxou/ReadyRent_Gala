// ═══════════════════════════════════════════════════════════════════
// STANDARD.Rent — Sovereign Unified API Client
// Auth (dual-track): HttpOnly cookie via credentials:'include' AND
// Authorization: Bearer from token-store. The Bearer channel is what keeps
// sessions alive inside cross-origin preview iframes, where browsers block
// third-party SameSite=Lax cookies.
// ═══════════════════════════════════════════════════════════════════

import { getAccessToken, clearAccessToken } from '@/lib/token-store';

// ──── CSRF Token (Double Submit Cookie pattern) ────
// Generated per session, sent as header on mutations.
// Server must validate it matches the cookie value.
function getCsrfToken(): string {
  if (typeof window === 'undefined') return '';
  let token = sessionStorage.getItem('csrf-token');
  if (!token) {
    token = crypto.randomUUID();
    sessionStorage.setItem('csrf-token', token);
  }
  return token;
}

// ──── Core Fetch Helper ────
// Returns { data, status, meta } to be compatible with axios response pattern
// that components use: `const res = await api.get(...); const d = res.data;`
// Generic with an axios-compatible default (`AxiosResponse<any>` semantics):
// callers may pass an explicit DTO type, otherwise `data` stays `any` because
// the backend payload shape is unvalidated at runtime.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiFetch<T = any>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    params?: Record<string, unknown>;
    headers?: Record<string, string>;
  } = {},
): Promise<{ data: T; status: number; meta?: unknown }> {
  let url = `/api/${path.replace(/^\/+/, '')}`;

  // Append query params
  if (options.params) {
    const qs = new URLSearchParams();
    Object.entries(options.params).forEach(([k, v]) => {
      if (v !== undefined && v !== null) {
        if (Array.isArray(v)) {
          v.forEach((item) => qs.append(k, String(item)));
        } else {
          qs.append(k, String(v));
        }
      }
    });
    const qStr = qs.toString();
    if (qStr) url += (url.includes('?') ? '&' : '?') + qStr;
  }

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const isMutating = options.method && options.method !== 'GET';
  const headers: Record<string, string> = isFormData ? { ...options.headers } : {
    'Content-Type': 'application/json',
    ...options.headers,
  };
  if (isMutating) {
    headers['X-CSRF-Token'] = getCsrfToken();
  }

  // Dual-track auth: Bearer token (works when cookies are blocked in
  // cross-origin preview iframes; server validates this header FIRST).
  const accessToken = getAccessToken();
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: isFormData ? options.body as BodyInit : options.body ? JSON.stringify(options.body) : undefined,
      credentials: 'include',
    });

    // Handle 204 No Content
    if (res.status === 204) {
      return { data: { success: true } as T, status: 204 };
    }

    // Session expired/invalid → drop the stale token so the auth gate
    // routes back to /login instead of looping 401s.
    if (res.status === 401) {
      clearAccessToken();
    }

    const json = await res.json();

    // Unwrap sovereign envelope: { success, data, meta } → return { data, status, meta }
    if (json && typeof json === 'object' && 'success' in json && 'data' in json) {
      return { data: json.data, status: res.status, meta: json.meta };
    }

    // Already raw data
    return { data: json, status: res.status };
  } catch (error) {
    const message = (error as Error)?.message || 'Network error';
    // Silently fail — toasts shown by callers using server error messages
    return { data: { error: message } as T, status: 0, meta: { failed: true } };
  }
}

// ──── Axios-Compatible `api` Instance ────
// Components use: `api.get('/path')`, `api.post('/path', body)`, etc.
// These return `{ data: ..., status: ... }` just like axios responses.
export const api = {
  get: <T = any>(url: string, config?: { params?: Record<string, unknown>; headers?: Record<string, string> }) =>
    apiFetch<T>(url, { method: 'GET', params: config?.params, headers: config?.headers }),

  post: <T = any>(url: string, body?: unknown, config?: { headers?: Record<string, string> }) =>
    apiFetch<T>(url, { method: 'POST', body, headers: config?.headers }),

  put: <T = any>(url: string, body?: unknown, config?: { headers?: Record<string, string> }) =>
    apiFetch<T>(url, { method: 'PUT', body, headers: config?.headers }),

  patch: <T = any>(url: string, body?: unknown, config?: { headers?: Record<string, string> }) =>
    apiFetch<T>(url, { method: 'PATCH', body, headers: config?.headers }),

  delete: <T = any>(url: string, config?: { headers?: Record<string, string> }) =>
    apiFetch<T>(url, { method: 'DELETE', headers: config?.headers }),
};
