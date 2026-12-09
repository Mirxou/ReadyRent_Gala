// Sovereign API Client - connects to Next.js /api/ gateway
import { SovereignResponse } from '@/types/sovereign';
import { getAccessToken, clearAccessToken } from '@/lib/token-store';

// Extended options type that supports query params (compatible with fetch RequestInit)
interface SovereignRequestOptions extends Omit<RequestInit, 'body'> {
  params?: Record<string, unknown>;
  body?: BodyInit | null;
}

export class SovereignClient {
  // Generic with `any` default (axios-compatible): callers that pass an
  // explicit DTO keep typed responses; untyped callers get `data: any` since
  // the backend payload shape is unvalidated at runtime.
  public async request<T = any>(
    endpoint: string,
    options?: SovereignRequestOptions
  ): Promise<SovereignResponse<T>> {
    // Build URL with optional query params
    // Always use relative path: /api/...  (avoids double-slash when API_BASE is "/")
    let path = endpoint.startsWith('http') ? endpoint : `/api${endpoint}`;
    if (options?.params) {
      const qs = new URLSearchParams();
      Object.entries(options.params).forEach(([k, v]) => {
        if (v !== undefined && v !== null) qs.append(k, String(v));
      });
      const qStr = qs.toString();
      if (qStr) path += (path.includes('?') ? '&' : '?') + qStr;
    }

    // Strip params from RequestInit before passing to fetch
    const { params: _params, ...fetchOptions } = options ?? {};

    // Dual-track auth: attach Bearer token (iframe preview has no cookies).
    // getSessionFromRequest() validates the Authorization header FIRST,
    // so this token is the primary auth channel when cookies are blocked.
    const accessToken = getAccessToken();
    const authHeaders: Record<string, string> = {};
    if (accessToken) {
      authHeaders['Authorization'] = `Bearer ${accessToken}`;
    }

    try {
      const response = await fetch(path, {
        ...fetchOptions,
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
          ...fetchOptions.headers,
        },
        credentials: 'include', // for cookies/JWT (same-origin fallback)
      });

      // Session expired/invalid → drop the stale token so the auth gate
      // can route the user back to /login instead of looping 401s.
      if (response.status === 401) {
        clearAccessToken();
      }

      // Check if system is halted (503 Service Unavailable)
      if (response.status === 503) {
        return {
          status: 'sovereign_halt',
          code: 'SYSTEM_HALT',
          dignity_preserved: true,
          message_ar: 'النظام متوقف مؤقتاً للصيانة',
          message_en: 'System temporarily halted for maintenance',
          data: null as unknown as T,
        };
      }

      // Handle 204 No Content (e.g. DELETE success)
      if (response.status === 204) {
        return {
          status: 'sovereign_proceeding',
          code: 'RESOLUTION_DELIVERED',
          dignity_preserved: true,
          message_ar: 'تمت العملية بنجاح',
          message_en: 'Operation successful',
          data: {} as T,
        };
      }

      const data = await response.json();

      // Warn if backend response doesn't follow sovereign spec
      if (data && typeof data === 'object' && !('dignity_preserved' in data)) {
        console.warn('⚠️ Response might be missing dignity_preserved flag!', path);
      }

      // Attach HTTP status to the returned data for callers that need it
      if (data && typeof data === 'object') {
        data.httpStatus = response.status;
      }

      return data;
    } catch (error) {
      // Use warn instead of error to avoid Next.js treating this as a build failure
      // during static generation when backend is unavailable
      console.warn('Sovereign Client: Connection unavailable:', (error as Error)?.message ?? error);
      return {
        status: 'sovereign_halt',
        code: 'SYSTEM_HALT',
        dignity_preserved: true,
        message_ar: 'خطأ في الاتصال بالنظام',
        message_en: 'Connection error',
        data: null as unknown as T,
      };
    }
  }

  // Convenience methods
  async get<T = any>(endpoint: string, options?: SovereignRequestOptions) {
    return this.request<T>(endpoint, { ...options, method: 'GET' });
  }

  async post<T = any>(endpoint: string, data?: unknown, options?: SovereignRequestOptions) {
    return this.request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async put<T = any>(endpoint: string, data?: unknown, options?: SovereignRequestOptions) {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async patch<T = any>(endpoint: string, data?: unknown, options?: SovereignRequestOptions) {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async delete<T = any>(endpoint: string, options?: SovereignRequestOptions) {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }

  /**
   * System status check — used by SovereignContext to detect sovereign_halt
   */
  async getSystemStatus() {
    return this.get<{ status: string; code?: string }>('/health');
  }
}

export const sovereignClient = new SovereignClient();
