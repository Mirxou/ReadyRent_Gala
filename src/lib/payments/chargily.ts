// ═══════════════════════════════════════════════════════════════
// STANDARD — مزوّد Chargily Pay (CIB + Edahabia)
// نقل من lib/payment-provider.ts القديم، مقترن بـ:
//   • وضع «غير مُهيّأ» صريح (CHARGILY_API_KEY غائب) → السداد يتحول
//     للمحفظة (نفس الحالة النهائية — سلوك بيئة الاختبار).
// ═══════════════════════════════════════════════════════════════
import {
  ChargilyClient,
  verifySignature,
} from "@chargily/chargily-pay";

/**
 * ناتج إنشاء جلسة دفع — اتحاد متمايز وفق اتحاد النتائج المنزلي
 * ({ ok: false, code } | { ok: true, ...payload}) ف يتميّز المستدعي
 * التضييق النمطي بدل الحقول الاختيارية العمياء (درس
 * lib_result_shape_fragmentation: success?:string اختيارية كانت
 * تمنع narrowing وتجبر فحوص null في كل مستدعي).
 */
export type ChargilyCheckoutResult =
  | { ok: true; checkoutUrl: string; checkoutId: string; paymentId: string }
  | { ok: false; code: string };

let _client: ChargilyClient | null = null;

export function isChargilyConfigured(): boolean {
  return Boolean(process.env.CHARGILY_API_KEY);
}

function getChargilyClient(): ChargilyClient {
  if (!_client) {
    const apiKey = process.env.CHARGILY_API_KEY;
    if (!apiKey) {
      throw new Error("CHARGILY_API_KEY is not set");
    }
    const rawMode = process.env.CHARGILY_MODE;
    const mode: "test" | "live" = rawMode === "live" ? "live" : "test";
    _client = new ChargilyClient({
      api_key: apiKey,
      mode,
    });
  }
  return _client;
}

export async function createChargilyCheckout(params: {
  amount: number; // دج
  paymentId: string;
  bookingId: string;
  description: string;
  purpose?: string; // "booking_payment" (افتراضي) أو "wallet_topup" — يوجّه الويبهوك
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  successUrl: string;
  failureUrl: string;
}): Promise<ChargilyCheckoutResult> {
  if (!isChargilyConfigured()) {
    return { ok: false, code: "CHARGILY_NOT_CONFIGURED" };
  }

  try {
    const client = getChargilyClient();
    const checkout = await client.createCheckout({
      amount: params.amount,
      currency: "dzd",
      description: params.description.slice(0, 100),
      success_url: params.successUrl,
      failure_url: params.failureUrl,
      locale: "ar",
      pass_fees_to_customer: false,
      metadata: {
        payment_id: params.paymentId,
        booking_id: params.bookingId,
        purpose: params.purpose ?? "booking_payment",
      },
    });

    if (!checkout?.id || !checkout?.checkout_url) {
      return { ok: false, code: "FAILED_TO_CREATE_CHECKOUT" };
    }

    return {
      ok: true,
      checkoutUrl: checkout.checkout_url,
      checkoutId: checkout.id,
      paymentId: params.paymentId,
    };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof Error ? error.message : "CHARGILY_ERROR",
    };
  }
}

/** تحقق توقيع Webhook — يجب قراءة الجسم الخام (Buffer) أولاً. */
export function verifyChargilyWebhookSignature(
  rawBody: Buffer,
  signature: string
): boolean {
  const apiKey = process.env.CHARGILY_API_KEY;
  if (!apiKey) return false;
  try {
    return verifySignature(rawBody, signature, apiKey);
  } catch {
    return false;
  }
}
