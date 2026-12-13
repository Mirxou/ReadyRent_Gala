// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — مزوّد Chargily Pay (CIB + Edahabia)
// نقل من lib/payment-provider.ts القديم، مقترن بـ:
//   • وضع «غير مُهيّأ» صريح (CHARGILY_API_KEY غائب) → السداد يتحول
//     للمحفظة (نفس الحالة النهائية — سلوك بيئة الاختبار).
// ═══════════════════════════════════════════════════════════════
import {
  ChargilyClient,
  verifySignature,
} from "@chargily/chargily-pay";

export interface ChargilyCheckoutResult {
  success: boolean;
  checkoutUrl?: string;
  checkoutId?: string;
  paymentId?: string;
  error?: string;
}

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
    _client = new ChargilyClient({
      api_key: apiKey,
      mode: (process.env.CHARGILY_MODE as "test" | "live") || "test",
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
    return { success: false, error: "CHARGILY_NOT_CONFIGURED" };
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
      return { success: false, error: "FAILED_TO_CREATE_CHECKOUT" };
    }

    return {
      success: true,
      checkoutUrl: checkout.checkout_url,
      checkoutId: checkout.id,
      paymentId: params.paymentId,
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "CHARGILY_ERROR",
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
