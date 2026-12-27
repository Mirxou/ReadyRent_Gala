import { NextRequest, NextResponse } from "next/server";
import { formatDZD } from "@/lib/dzd";
import { db } from "@/lib/db";
import { logger, errorMessage } from "@/lib/logger";
import { requireSession } from "@/lib/auth-gate";
import { WALLET_INSUFFICIENT, isWalletInsufficient } from "@/lib/bookings/sentinels";
import { postMoneyEvent } from "@/lib/money/post-money-event";
import { isKycVerified, kycRequiredResponse } from "@/lib/kyc/gate";
import { checkWalletRateLimit } from "@/lib/rate-limiter";

const MAX_WITHDRAW = 50_000; // سقف السحب الواحد — حرفي من القديم
const METHODS = ["baridimob", "ccp", "bank_card"];

/**
 * POST /api/wallet/withdraw — سحب ذرّي (Serializable بالنية عبر شرط decrement).
 */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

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

    // حماية من استنزاف المحفظة — 20 عملية/دقيقة (نمط مشتريات المحفظة الموحد)
    const rateCheck = await checkWalletRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة جداً — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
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
      // B1: الخصم + سجل WITHDRAWAL عبر سدّ المال الموحّد — شرط الرصيد
      // الكافي أصبح حارس rollback على مستوى القيد (MONEY_EVENT_NEGATIVE_BALANCE)
      // بدل شرط where الشرطي الهش؛ النوتة والهاش حرفيّان من القديم.
      const { walletBalance: newBalance, transactionId } = await postMoneyEvent(tx, {
        userId: user.id,
        direction: "debit",
        amount,
        transactionType: "WITHDRAWAL",
        note: `سحب عبر ${method} — معالجة تحويل يدوي خلال 48 ساعة`,
        hash: `wd_${Date.now().toString(36)}`,
      });
      return { walletBalance: newBalance, withdrawalId: transactionId };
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
        logger.error("api/withdraw notification failed for " + user.id, errorMessage(e))
      );

    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return NextResponse.json({ error: "الرصيد غير كافٍ للسحب" }, { status: 402 });
    }
    logger.error("api/wallet/withdraw", "wallet withdraw error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر تنفيذ السحب" }, { status: 500 });
  }
}
