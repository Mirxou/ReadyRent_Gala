// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — اختبارات انحدار الحارس الأمني (SEC-AUDIT-V1)
// يثبت سلوك حماية CSRF المركزية (src/middleware.ts) بالسلوك الفعلي:
//   • Origin مزوّر على طفرة بكوكي جلسة → 403 CSRF_BLOCKED
//   • Referer مزوّر → 403
//   • Sec-Fetch-Site: cross-site → 403
//   • Origin موثوق (نفس المضيف) → يعمل المسار الطبيعي بلا عائق
//   • بلا مؤشرات منشأ (عميل غير متصفح: الاختبارات والتكامل) → يعمل
//   • GET (طريقة آمنة) لا يُحجب مهذا كان المنشأ
//   • webhook Chargily معفى من الفحص (محرس بتوقيعه الخاص)
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect, beforeAll } from "bun:test";
import { api, createFreshTestUser, BASE_URL } from "./helpers";

const EVIL_ORIGIN = "https://attacker.example";
const TRUSTED_ORIGIN = BASE_URL; // نفس مضيف الخادم — 127.0.0.1:3000

let cookie = "";

beforeAll(async () => {
  const health = await api<{ status: string }>("GET", "/api/health");
  if (health.status !== 200) {
    throw new Error(`الخادم غير حي على ${BASE_URL} — شغّل bun run dev أولاً`);
  }
  const user = await createFreshTestUser();
  const login = await api<{ user?: { id: string } }>("POST", "/api/auth/login", {
    body: { email: user.email, password: user.password },
  });
  if (login.status !== 200 || !login.sessionToken) {
    throw new Error(`فشل تهيئة الجلسة (${login.status})`);
  }
  cookie = login.sessionToken;
});

describe("حارس CSRF المركزي (SEC-AUDIT-V1)", () => {
  test("الطفرة بكوكي + Origin مزوّر → 403 CSRF_BLOCKED", async () => {
    const r = await api("POST", "/api/wallet/topup", {
      cookie,
      headers: { origin: EVIL_ORIGIN },
      body: { amount: 500 },
    });
    expect(r.status).toBe(403);
    expect((r.data as { code?: string }).code).toBe("CSRF_BLOCKED");
  });

  test("الطفرة بكوكي + Referer مزوّر → 403 CSRF_BLOCKED", async () => {
    const r = await api("POST", "/api/wallet/topup", {
      cookie,
      headers: { referer: `${EVIL_ORIGIN}/attack` },
      body: { amount: 500 },
    });
    expect(r.status).toBe(403);
    expect((r.data as { code?: string }).code).toBe("CSRF_BLOCKED");
  });

  test("الطفرة بكوكي + Sec-Fetch-Site: cross-site (بلا Origin/Referer) → 403", async () => {
    const r = await api("POST", "/api/wallet/topup", {
      cookie,
      headers: { "sec-fetch-site": "cross-site" },
      body: { amount: 500 },
    });
    expect(r.status).toBe(403);
    expect((r.data as { code?: string }).code).toBe("CSRF_BLOCKED");
  });

  test("Origin: null (إطارات محجوزة/إعادة توجيه غريبة) → 403", async () => {
    const r = await api("POST", "/api/wallet/topup", {
      cookie,
      headers: { origin: "null" },
      body: { amount: 500 },
    });
    expect(r.status).toBe(403);
  });

  test("الطفرة بكوكي + Origin موثوق (نفس المضيف) → المسار يعمل (200)", async () => {
    const r = await api<{ mode: string }>("POST", "/api/wallet/topup", {
      cookie,
      headers: { origin: TRUSTED_ORIGIN },
      body: { amount: 500 },
    });
    expect(r.status).toBe(200);
    expect(r.data.mode).toBe("sandbox_card");
  });

  test("الطفرة بكوكي بلا مؤشرات منشأ (عميل تكامل) → يعمل (توافق خلفي)", async () => {
    const r = await api<{ mode: string }>("POST", "/api/wallet/topup", {
      cookie,
      body: { amount: 500 },
    });
    expect(r.status).toBe(200);
    expect(r.data.mode).toBe("sandbox_card");
  });

  test("بلا كوكي جلسة → الحارس يمرّ والمسار نفسه يردّ 401 (لا تداخل)", async () => {
    const r = await api("POST", "/api/wallet/topup", {
      headers: { origin: EVIL_ORIGIN },
      body: { amount: 500 },
    });
    expect(r.status).toBe(401);
  });

  test("GET (طريقة آمنة) بمنشأ مزوّر → لا يُحجب (قراءات فقط)", async () => {
    const r = await api("GET", "/api/wallet", {
      cookie,
      headers: { origin: EVIL_ORIGIN },
    });
    expect(r.status).toBe(200);
  });

  test("webhook Chargily معفى من الحارس → يصل لمساره الخاص (400 بلا توقيع)", async () => {
    // لا كوكي ولا منشأ موثوق — يصل للتحقق HMAC في المسار نفسه
    const r = await api("POST", "/api/payments/webhook", {
      headers: { origin: EVIL_ORIGIN },
      body: {},
    });
    expect(r.status).toBe(400); // رفض توقيع المسار — لا حجب CSRF
    expect((r.data as { code?: string }).code).not.toBe("CSRF_BLOCKED");
  });
});
