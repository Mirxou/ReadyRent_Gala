// ═══════════════════════════════════════════════════════════════
// W-1 — اختبار Webhook Chargily (تسليم خارج الترتيب + التوقيع + المبلغ)
//
// الثغرة التي رصدها التدقيق الحي: «checkout.failed» متأخرة بعد
// «checkout.paid» كانت تقلب دفعة مكتملة إلى failed — المال يبقى محتجزاً
// والسجل «فاشلاً». الإصلاح: حارس قراءة (status !== failed/completed)
// + updateMany بشرط الحالة ذاته داخل الكتابة.
//
// متطلبات التشغيل: الخادم الحي على TEST_BASE_URL بمفتاح توقيع معروف —
// CHARGILY_API_KEY=test_dummy_key_123 (نفس بيئة المرآة CI). التوقيع
// محسوب هنا بجدوى HMAC-SHA256(hex) على الجسم الخام — نفس خوارزمية
// @chargily/chargily-pay#verifySignature حرفياً.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { createHmac } from "crypto";
import { PrismaClient } from "@prisma/client";
import { api, createFreshTestUser, cleanupTestUserData } from "./helpers";

afterAll(async () => {
  await cleanupTestUserData();
});

// TEST-DB-OVERRIDE (CI-FIX): datasourceUrl صريح يتجاوز schemaEnvPath/.env
// — الاختبارات تضرب القاعدة نفسها التي يضربها الخادم المُختبر.
const db = new PrismaClient(
  process.env.TEST_DATABASE_URL
    ? { datasourceUrl: process.env.TEST_DATABASE_URL }
    : undefined
);

const SIGNING_KEY = process.env.CHARGILY_API_KEY ?? "test_dummy_key_123";
const AMOUNT = 2500;

function sign(rawBody: string, key: string = SIGNING_KEY): string {
  return createHmac("sha256", key).update(rawBody).digest("hex");
}

interface EventOpts {
  type: string;
  status: string;
  checkoutId: string;
  paymentId: string;
  amount?: number;
}

function checkoutEvent(opts: EventOpts): object {
  return {
    type: opts.type,
    data: {
      id: opts.checkoutId,
      status: opts.status,
      amount: opts.amount ?? AMOUNT,
      currency: "dzd",
      metadata: {
        payment_id: opts.paymentId,
        booking_id: "",
        purpose: "wallet_topup",
      },
    },
  };
}

/**
 * إرسال حدث webhook — موقّع افتراضياً بالمفتاح الصحيح.
 *  { sign: false }      → بلا ترويسة (اختبار الغياب → 400)
 *  { signingKey: key }  → توقيع بمفتاح مغاير (اختبار الرفض → 403)
 */
async function postWebhook(
  payload: object,
  opts: { sign?: boolean; signingKey?: string } = {}
) {
  const headers: Record<string, string> = {};
  if (opts.sign !== false) {
    headers.signature = sign(JSON.stringify(payload), opts.signingKey ?? SIGNING_KEY);
  }
  // api() تسلسل الجسم بـ JSON.stringify — نفس السلسلة الموقّعة أعلاه
  return api("POST", "/api/payments/webhook", { body: payload, headers });
}

let userId = "";
let balanceStart = 0;
// الدفعة A: تظل pending — تختبر رفض التوقيع/المبلغ
let paymentA = "";
// الدفعة B: مسار paid → replay → failed خارج الترتيب (قلب W-1)
let paymentB = "";
// الدفعة C: فشل عادي على pending (السكة السليمة تبقى تعمل)
let paymentC = "";

beforeAll(async () => {
  const health = await api<{ status: string }>("GET", "/api/health");
  if (health.status !== 200) {
    throw new Error(
      `الخادم غير حي على ${process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000"} — شغّل الخادم أولاً (مع CHARGILY_API_KEY=test_dummy_key_123)`
    );
  }

  const user = await createFreshTestUser();
  userId = user.id;
  const login = await api("POST", "/api/auth/login", {
    body: { email: user.email, password: user.password },
  });
  expect(login.status).toBe(200);

  const u = await db.user.findUnique({
    where: { id: userId },
    select: { walletBalance: true },
  });
  balanceStart = Number(u?.walletBalance ?? 0); // Number(): درع Phase L (bigint على PG)

  const stamp = Date.now().toString(36);
  const mk = async (checkoutSuffix: string) => {
    const p = await db.payment.create({
      data: {
        userId,
        bookingId: null,
        amount: AMOUNT,
        method: "card",
        status: "pending",
        escrowStatus: null,
        providerPaymentId: `chk_wht_${stamp}_${checkoutSuffix}`,
      },
    });
    return p.id;
  };
  paymentA = await mk("a");
  paymentB = await mk("b");
  paymentC = await mk("c");
});

async function walletOf(): Promise<number> {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { walletBalance: true },
  });
  return Number(u?.walletBalance ?? -1); // Number(): درع Phase L
}

async function statusOf(paymentId: string): Promise<string> {
  const p = await db.payment.findUnique({
    where: { id: paymentId },
    select: { status: true },
  });
  return p?.status ?? "missing";
}

describe("POST /api/payments/webhook — Chargily", () => {
  test("missing signature → 400 + الدفعة تبقى pending", async () => {
    const res = await postWebhook(
      checkoutEvent({
        type: "checkout.paid",
        status: "paid",
        checkoutId: `chk_wht_a_${Date.now().toString(36)}`,
        paymentId: paymentA,
      }),
      { sign: false }
    );
    expect(res.status).toBe(400);
    expect((res.data as { error?: string }).error).toBe("MISSING_SIGNATURE");
    expect(await statusOf(paymentA)).toBe("pending");
    expect(await walletOf()).toBe(balanceStart);
  });

  test("invalid signature → 403 + لا ائتمان", async () => {
    const res = await postWebhook(
      checkoutEvent({
        type: "checkout.paid",
        status: "paid",
        checkoutId: "chk_wht_a",
        paymentId: paymentA,
      }),
      { signingKey: "attacker_key_does_not_match" }
    );
    expect(res.status).toBe(403);
    expect((res.data as { error?: string }).error).toBe("INVALID_SIGNATURE");
    expect(await statusOf(paymentA)).toBe("pending");
    expect(await walletOf()).toBe(balanceStart);
  });

  test("amount mismatch → 400 + لا ائتمان (حارس SEC-VICTORY M-4)", async () => {
    const res = await postWebhook(
      checkoutEvent({
        type: "checkout.paid",
        status: "paid",
        checkoutId: "chk_wht_a",
        paymentId: paymentA,
        amount: AMOUNT + 500,
      })
    );
    expect(res.status).toBe(400);
    expect((res.data as { error?: string }).error).toBe("AMOUNT_MISMATCH");
    expect(await statusOf(paymentA)).toBe("pending");
    expect(await walletOf()).toBe(balanceStart);
  });

  test("valid checkout.paid → 200 + ائتمان مرة واحدة", async () => {
    const res = await postWebhook(
      checkoutEvent({
        type: "checkout.paid",
        status: "paid",
        checkoutId: "chk_wht_b",
        paymentId: paymentB,
      })
    );
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ received: true });
    expect(await statusOf(paymentB)).toBe("completed");
    expect(await walletOf()).toBe(balanceStart + AMOUNT);

    const deposits = await db.transaction.count({
      where: { userId, type: "DEPOSIT", amount: AMOUNT },
    });
    expect(deposits).toBe(1);
  });

  test("replay نفس الحدث → 200 + بلا ائتمان مضاعف", async () => {
    const res = await postWebhook(
      checkoutEvent({
        type: "checkout.paid",
        status: "paid",
        checkoutId: "chk_wht_b",
        paymentId: paymentB,
      })
    );
    expect(res.status).toBe(200);
    expect(await statusOf(paymentB)).toBe("completed");
    expect(await walletOf()).toBe(balanceStart + AMOUNT);

    const deposits = await db.transaction.count({
      where: { userId, type: "DEPOSIT", amount: AMOUNT },
    });
    expect(deposits).toBe(1);
  });

  test("W-1: checkout.failed خارج الترتيب بعد paid → 200 + الحالة تبقى completed", async () => {
    const res = await postWebhook(
      checkoutEvent({
        type: "checkout.failed",
        status: "failed",
        checkoutId: "chk_wht_b",
        paymentId: paymentB,
      })
    );
    expect(res.status).toBe(200);
    // الإصلاح الحاسم: دفعة مكتملة (مال محتجز فعلاً) لا تنقلب أبداً
    expect(await statusOf(paymentB)).toBe("completed");
    expect(await walletOf()).toBe(balanceStart + AMOUNT);
  });

  test("checkout.failed على دفعة pending → السكة السليمة: تُوسم failed فعلاً", async () => {
    const res = await postWebhook(
      checkoutEvent({
        type: "checkout.failed",
        status: "failed",
        checkoutId: "chk_wht_c",
        paymentId: paymentC,
      })
    );
    expect(res.status).toBe(200);
    expect(await statusOf(paymentC)).toBe("failed");
    expect(await walletOf()).toBe(balanceStart + AMOUNT);
  });
});
