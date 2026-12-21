import { NextRequest, NextResponse } from "next/server";
import { formatDZD } from "@/lib/payments/dzd";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getSessionUser } from "@/lib/session";
import { WALLET_INSUFFICIENT, isWalletInsufficient } from "@/lib/bookings/sentinels";
import { isKycVerified, kycRequiredResponse } from "@/lib/kyc/kyc-gate";

const MAX_WITHDRAW = 50_000; // سقف السحب الواحد — حرفي من القديم
const METHODS = ["baridimob", "ccp", "bank_card"];

/**
 * POST /api/wallet/withdraw — سحب ذرّي (Serializable بالنية عبر شرط decrement).
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول للسحب" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const amount = Number(body?.amount ?? 0);
    const method = typeof body?.method === "string" ? body.method : "";

    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_WITHDRAW) {
      return NextResponse.json(
        { error: `مبلغ السحب يجب أن يكون بين 1 و ${formatDZD(MAX_WITHDRAW)}` },
        { status: 400 }
      );
    }
    if (!METHODS.includes(method)) {
      return NextResponse.json(
        { error: "وسيلة السحب غير صالحة (baridimob / ccp / bank_card)" },
        { status: 400 }
      );
    }

    // ── بوابة KYC (15-KYC-KYB): السحب حركة مالية خارج المنصة —
    // هوية موثّقة شرط مسبق (روح 05-01).
    if (!(await isKycVerified(user.id))) {
      return kycRequiredResponse();
    }

    const result = await db.$transaction(async (tx) => {
      const fresh = await tx.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true },
      });
      if (!fresh || fresh.walletBalance < amount) {
        throw new Error(WALLET_INSUFFICIENT);
      }
      const updated = await tx.user.update({
        where: { id: user.id, walletBalance: { gte: amount } },
        data: { walletBalance: { decrement: amount } },
      });
      const record = await tx.transaction.create({
        data: {
          userId: user.id,
          type: "WITHDRAWAL",
          amount,
          note: `سحب عبر ${method} — معالجة تحويل يدوي خلال 48 ساعة`,
          hash: `wd_${Date.now().toString(36)}`,
        },
      });
      return { walletBalance: updated.walletBalance, withdrawalId: record.id };
    });

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "financial",
          title: "طلب سحب مسجّل",
          message: `طلب سحب ${formatDZD(amount)} قيد المعالجة — يُحوَّل خلال 48 ساعة.`,
        },
      })
      .catch((e) =>
        logger.error("withdraw notification failed for " + user.id, e instanceof Error ? e.message : String(e))
      );

    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return NextResponse.json({ error: "الرصيد غير كافٍ للسحب" }, { status: 402 });
    }
    logger.error("api/api/wallet/withdraw", "wallet withdraw error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تنفيذ السحب" }, { status: 500 });
  }
}
