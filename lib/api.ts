/* eslint-disable @typescript-eslint/no-explicit-any */

// ═══════════════════════════════════════════════════════════════════
// STANDARD.Rent — Sovereign Unified API Client
// Auth (dual-track):
//   1. HttpOnly cookie sent automatically via credentials: 'include'
//      (same-origin / production channel).
//   2. Authorization: Bearer <token> from localStorage — the channel that
//      keeps working inside cross-origin preview iframes (chat.z.ai →
//      *.space-z.ai) where third-party cookies are blocked. The server
//      validates this header FIRST via getSessionFromRequest().
// ═══════════════════════════════════════════════════════════════════

import { getAccessToken } from '@/lib/token-store';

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

async function apiFetch(
  path: string,
  options: {
    method?: string;
    body?: any;
    params?: Record<string, any>;
    headers?: Record<string, string>;
  } = {},
): Promise<{ data: any; status: number; meta?: any }> {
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

  // Dual-track auth: Bearer token — keeps API calls authorized inside
  // cross-origin preview iframes where the SameSite=Lax session cookie
  // is blocked. Ignored harmlessly when the cookie channel is alive.
  const accessToken = getAccessToken();
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: isFormData ? options.body : options.body ? JSON.stringify(options.body) : undefined,
      credentials: 'include',
    });

    // Handle 204 No Content
    if (res.status === 204) {
      return { data: { success: true }, status: 204 };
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
    return { data: { error: message }, status: 0, meta: { failed: true } };
  }
}

// ──── Axios-Compatible `api` Instance ────
// Components use: `api.get('/path')`, `api.post('/path', body)`, etc.
// These return `{ data: ..., status: ... }` just like axios responses.
export const api = {
  get: (url: string, config?: { params?: any; headers?: any }) =>
    apiFetch(url, { method: 'GET', params: config?.params, headers: config?.headers }),

  post: (url: string, body?: any, config?: { headers?: any }) =>
    apiFetch(url, { method: 'POST', body, headers: config?.headers }),

  put: (url: string, body?: any, config?: { headers?: any }) =>
    apiFetch(url, { method: 'PUT', body, headers: config?.headers }),

  patch: (url: string, body?: any, config?: { headers?: any }) =>
    apiFetch(url, { method: 'PATCH', body, headers: config?.headers }),

  delete: (url: string, config?: { headers?: any }) =>
    apiFetch(url, { method: 'DELETE', headers: config?.headers }),
};

// ═══════════════════════════════════════════════════════════════════
// API Endpoint Objects — same shape as before, now using fetch
// ═══════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════
// Shared types (re-exported for components that import them from '@/lib/api')
// ═══════════════════════════════════════════════════════════════════

export type Product = {
  id: string;
  slug?: string;
  name_ar?: string;
  name_en?: string;
  description_ar?: string;
  description_en?: string;
  category?: { id: string; name_ar?: string; name_en?: string; slug?: string };
  category_id?: string;
  price_per_hour?: number;
  price_per_day?: number;
  price_per_month?: number;
  images?: string | Array<{ image?: string; url?: string }>;
  primary_image?: string;
  image?: string;
  is_premium?: boolean;
  vendor_verified?: boolean;
  is_verified?: boolean;
  vendor_trust_score?: number;
  supported_units?: string;
  rating?: number;
  deposit_mode?: string;
  required_kyc_tier?: string;
  is_wishlisted?: boolean;
  [key: string]: unknown;
};

export type ServiceItem = {
  id: string;
  name_ar?: string;
  name_en?: string;
  description_ar?: string;
  description_en?: string;
  price?: number;
  category?: string;
  category_ar?: string;
  image?: string;
  location?: string;
  rating?: number;
  is_verified?: boolean;
  [key: string]: unknown;
};

export type Dispute = {
  id: string;
  title?: string;
  description?: string;
  status?: string;
  user_id?: string;
  booking_id?: string;
  created_at?: string;
  [key: string]: unknown;
};

export type BookingCreateData = {
  product_id: string;
  start_date: string;
  end_date: string;
  quantity?: number;
  size?: string;
  color?: string;
  notes?: string;
  [key: string]: unknown;
};

export type ModerationReview = {
  id: string;
  action: 'approve' | 'reject';
  reason?: string;
  [key: string]: unknown;
};

export const authApi = {
  // BUG-FIX: the login page calls authApi.login({ email, password }) with ONE object.
  // The old two-parameter signature (email, password) received the whole object as
  // the first argument, producing { email: {email, password} } — a 400 on every login.
  // Signature now matches lib/api/auth.ts (object form).
  login: (data: { email: string; password: string }) =>
    apiFetch('auth/login', { method: 'POST', body: data }),
  register: (data: any) =>
    apiFetch('auth/register', { method: 'POST', body: data }),
  logout: () =>
    apiFetch('auth/logout', { method: 'POST' }),
  me: () =>
    apiFetch('auth/profile'),
  passwordResetRequest: (data: { email: string }) =>
    apiFetch('auth/forgot-password', { method: 'POST', body: data }),
  passwordResetConfirm: (data: { token: string; password: string; confirmPassword: string }) =>
    apiFetch('auth/reset-password', { method: 'POST', body: data }),
  // WIP (team kilo/dark-willow-hzw batch): 2FA enrollment endpoints.
  // Backend routes pending; components in src/shared/components/sovereign/2fa-enrollment.tsx.
  generate2FASecret: () => apiFetch('auth/2fa/secret'),
  enable2FA: (data: { secret: string; token: string }) =>
    apiFetch('auth/2fa/enable', { method: 'POST', body: data }),
};

export const productsApi = {
  getAll: (params?: any) => apiFetch('products', { params }),
  getById: (id: string) => apiFetch(`products/${id}`),
  getCategories: () => apiFetch('products/categories'),
  getSearchSuggestions: (query: string) => apiFetch('products/search-suggestions', { params: { q: query } }),
  getWishlist: () => apiFetch('products/wishlist'),
  addToWishlist: (productId: string) => apiFetch('products/wishlist', { method: 'POST', body: { product_id: productId } }),
  removeFromWishlist: (id: string) => apiFetch(`products/wishlist/${id}`, { method: 'DELETE' }),
  getRecommendations: (id: string) => apiFetch(`products/${id}/recommendations`),
  getBySlug: (slug: string) => apiFetch(`products/${slug}`),
};

export const bookingsApi = {
  create: (data: any) => apiFetch('bookings/create', { method: 'POST', body: data }),
  getAll: () => apiFetch('bookings'),
  getById: (id: string) => apiFetch(`bookings/${id}`),
  updateStatus: (id: string, status: string) => apiFetch(`bookings/${id}/status`, { method: 'PATCH', body: { status } }),
  getCart: () => apiFetch('bookings/cart'),
  addToCart: (data: any) => apiFetch('bookings/cart/items', { method: 'POST', body: data }),
  removeFromCart: (id: string) => apiFetch(`bookings/cart/items/${id}`, { method: 'DELETE' }),
  createBookingFromCart: (data?: any) => apiFetch('bookings/create', { method: 'POST', body: data }),
  getWaitlist: () => apiFetch('bookings/waitlist'),
  addToWaitlist: (data: any) => apiFetch('bookings/waitlist', { method: 'POST', body: data }),
  removeFromWaitlist: (id: string) => apiFetch(`bookings/waitlist/${id}`, { method: 'DELETE' }),
  cancel: (id: string, data?: { reason?: string }) =>
    apiFetch(`bookings/${id}/cancel`, { method: 'POST', body: data }),
};

export const disputesApi = {
  getDisputes: (params?: any) => apiFetch('disputes', { params }),
  getDispute: (id: string) => apiFetch(`disputes/${id}`),
  createDispute: (data: any) => apiFetch('disputes/create', { method: 'POST', body: data }),
  createDisputeMessage: (id: string, data: any) => apiFetch(`disputes/${id}/messages`, { method: 'POST', body: data }),
  uploadEvidence: (disputeId: string, formData: FormData) =>
    apiFetch(`disputes/${disputeId}/messages`, { method: 'POST', body: formData }),
  getDisputeHistory: (id: string) => apiFetch(`disputes/${id}/history`),
  appeal: (id: string, data: { reason: string; description: string }) =>
    apiFetch(`disputes/${id}/appeal`, { method: 'POST', body: data }),
};

export const adminApi = {
  getDashboardStats: () => apiFetch('analytics/admin/dashboard'),
  getRevenue: (params?: { days?: number }) => apiFetch('analytics/admin/revenue', { params }),
  getDailyAnalyticsSummary: (params?: { days?: number }) => apiFetch('analytics/daily/summary', { params }),
  getSalesReport: (params?: { days?: number; export?: boolean }) => apiFetch('analytics/admin/sales-report', { params }),
  getAllUsers: (params?: any) => apiFetch('admin/users', { params }),
  updateUser: (id: string, data: any) => apiFetch(`admin/users/${id}`, { method: 'PATCH', body: data }),
  getAllBookings: (params?: any) => apiFetch('admin/bookings', { params }),
  getBookingStats: () => apiFetch('admin/bookings/stats'),
  getAllProducts: (params?: any) => apiFetch('products/admin', { params }),
  createProduct: (data: any) => apiFetch('products/admin', { method: 'POST', body: data }),
  updateProduct: (id: string, data: any) => apiFetch(`products/admin/${id}`, { method: 'PUT', body: data }),
  deleteProduct: (id: string) => apiFetch(`products/admin/${id}`, { method: 'DELETE' }),
  getAllBranches: () => apiFetch('admin/branches'),
  createBranch: (data: any) => apiFetch('admin/branches', { method: 'POST', body: data }),
  updateBranch: (id: string, data: any) => apiFetch(`admin/branches/${id}`, { method: 'PATCH', body: data }),
  deleteBranch: (id: string) => apiFetch(`admin/branches/${id}`, { method: 'DELETE' }),
  getIntelligenceReport: (params?: any) => apiFetch('analytics/intelligence/report', { params }),
  getTopProducts: (params?: any) => apiFetch('analytics/products/top_products', { params }),
};

export const reviewsApi = {
  getAll: (params?: any) => apiFetch('reviews', { params }),
  create: (data: any) => apiFetch('reviews/create', { method: 'POST', body: data }),
  moderate: (id: string, data: { action: 'approve' | 'reject'; reason?: string }) =>
    apiFetch(`reviews/${id}/moderate`, { method: 'PATCH', body: data }),
};

export const chatbotApi = {
  quickChat: (message: string, options?: { language?: string; [key: string]: any }) =>
    apiFetch('chatbot/quick-chat', { method: 'POST', body: { message, language: options?.language || 'ar', ...options } }),
  chat: (message: string, sessionId: string, language: string = 'ar') =>
    apiFetch('chatbot/chat', { method: 'POST', body: { message, sessionId, language } }),
  createSession: (options?: { language?: string }) =>
    apiFetch('chatbot/chat', { method: 'POST', body: { message: '', sessionId: crypto.randomUUID(), language: options?.language || 'ar' } }),
  sendMessage: (sessionId: string, message: string) =>
    apiFetch('chatbot/chat', { method: 'POST', body: { message, sessionId, language: 'ar' } }),
};

export const bundlesApi = {
  getAll: (params?: any) => apiFetch('bundles/bundles', { params }),
  getById: (id: string) => apiFetch(`bundles/${id}`),
  calculatePrice: (id: string, params: { start_date: string; end_date: string }) =>
    apiFetch(`bundles/${id}/calculate-price`, { params }),
  book: (id: string, data: any) => apiFetch(`bundles/${id}/book`, { method: 'POST', body: data }),
};

export const cancellationApi = {
  getPolicy: (bookingId: string) => apiFetch(`bookings/${bookingId}/cancellation-policy`),
};

export const depositApi = {
  calculateDeposit: (params: { product_id: string; start_date: string; end_date: string }) =>
    apiFetch('bookings/calculate-deposit', { params }),
};

export const analyticsApi = {
  trackEvent: (data: any) => apiFetch('analytics/events', { method: 'POST', body: data }),
  getEvents: (params?: any) => apiFetch('analytics/events', { params }),
  getProductActivity: (productId: number) => apiFetch(`analytics/live/activity/${productId}`),
  getUserBehavior: (params?: any) => apiFetch('analytics/daily/summary', { params }),
  getDailyAnalytics: (params?: { days?: number }) => apiFetch('analytics/daily/summary', { params }),
};

export const paymentsApi = {
  getAll: () => apiFetch('payments/payments'),
  getMethods: () => apiFetch('payments/methods'),
  create: (data: any) => apiFetch('payments/create', { method: 'POST', body: data }),
  verifyOtp: (data: { paymentId: string; otp: string }) =>
    apiFetch('payments/verify-otp', { method: 'POST', body: data }),
  // WIP (team kilo/dark-willow-hzw batch): escrow vault metrics pulse.
  // Consumed by src/features/finance/components/escrow-pulse.tsx.
  getEscrowMetrics: () => apiFetch('payments/escrow/metrics'),
};

export const socialApi = {
  vouch: (userId: string) => apiFetch(`social/vouch/${userId}`, { method: 'POST' }),
  getSocialScore: (userId: string) => apiFetch(`social/score/${userId}`),
  getFeed: (params?: any) => apiFetch('social/feed', { params }),
};

// WIP (team kilo/dark-willow-hzw batch): public justice ledger.
// Consumed by src/features/judicial/components/judicial-ledger.tsx.
export const judicialApi = {
  getPublicLedger: () => apiFetch('disputes/ledger'),
};

export const verificationApi = {
  submit: (facePhoto: string) => apiFetch('verification/submit', { method: 'POST', body: { face_photo: facePhoto } }),
  getStatus: () => apiFetch('verification/status'),
  getPending: () => apiFetch('verification/pending'),
  vote: (verificationId: string, vote: 'approve' | 'reject', comment?: string) =>
    apiFetch('verification/vote', { method: 'POST', body: { verification_id: verificationId, vote, comment } }),
};

// ──── الأنظمة المساندة ────

export const artisansApi = {
  getAll: (params?: any) => apiFetch('artisans/artisans', { params }),
};

export const vendorsApi = {
  getAll: (params?: any) => apiFetch('vendors/vendors', { params }),
  getDashboard: () => apiFetch('vendors/dashboard'),
};

export const servicesApi = {
  getAll: (params?: any) => apiFetch('services', { params }),
  getCategories: () => apiFetch('services/categories'),
  book: (data: any) => apiFetch('services/book', { method: 'POST', body: data }),
};

export const contractsApi = {
  getById: (id: string) => apiFetch(`contracts/${id}`),
  getByBookingId: (bookingId: string) => apiFetch(`contracts?booking=${bookingId}`),
  sign: (contractId: string) =>
    apiFetch(`contracts/${contractId}/sign`, { method: 'POST' }),
};

export const returnsApi = {
  getAll: (params?: any) => apiFetch('returns', { params }),
  create: (data: any) => apiFetch('returns/create', { method: 'POST', body: data }),
};

export const walletApi = {
  getBalance: () => apiFetch('wallet'),
  deposit: (data: any) => apiFetch('wallet/deposit', { method: 'POST', body: data }),
  withdraw: (data: any) => apiFetch('wallet/withdraw', { method: 'POST', body: data }),
  transfer: (data: any) => apiFetch('wallet/transfer', { method: 'POST', body: data }),
};

export const notificationsApi = {
  getAll: (params?: any) => apiFetch('notifications', { params }),
  markRead: (id: string) => apiFetch(`notifications/${id}`, { method: 'PATCH', body: { is_read: true } }),
  markAllRead: () => apiFetch('notifications/read-all', { method: 'PATCH' }),
};

export const insuranceApi = {
  getAll: () => apiFetch('insurance'),
  purchase: (data: any) => apiFetch('insurance/purchase', { method: 'POST', body: data }),
};

export const subscriptionsApi = {
  getAll: () => apiFetch('subscriptions'),
  subscribe: (data: any) => apiFetch('subscriptions/subscribe', { method: 'POST', body: data }),
  cancel: (planId: string) => apiFetch('subscriptions/cancel', { method: 'POST', body: { planId } }),
};

export const blogApi = {
  getAll: (params?: any) => apiFetch('blog', { params }),
  getById: (id: string) => apiFetch(`blog/${id}`),
  getBySlug: (slug: string) => apiFetch(`blog/${slug}`),
};

export const cmsApi = {
  getPages: (params?: any) => apiFetch('cms/pages', { params }),
  getBySlug: (slug: string) => apiFetch(`cms/pages/${slug}`),
  create: (data: any) => apiFetch('cms/pages', { method: 'POST', body: data }),
  update: (id: string, data: any) => apiFetch(`cms/pages/${id}`, { method: 'PUT', body: data }),
  delete: (id: string) => apiFetch(`cms/pages/${id}`, { method: 'DELETE' }),
};

export const contactApi = {
  submit: (data: any) => apiFetch('contact', { method: 'POST', body: data }),
};