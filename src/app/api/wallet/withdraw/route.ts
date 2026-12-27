import { NextRequest, NextResponse } from "next/server";
import { formatDZD } from "@/lib/dzd";
import { db } from "@/lib/db";
import { logger, errorMessage } from "@/lib/logger";
import { requireSession } from "@/lib/auth-gate";
import { WALLET_INSUFFICIENT, isWalletInsufficient } from "@/lib/bookings/sentinels";
import { postMoneyEvent } from "@/lib/money/post-money-event";
import { isKycVerified, kycRequiredResponse } from "@/lib/kyc/gate";
import { checkWalletRateLimit } from "@/lib/rate-limiter";
import {
  WITHDRAW_METHODS,
  WITHDRAW_MAX_AMOUNT,
  WITHDRAW_METHOD_LABELS,
  normalizeAccountNumber,
  validateWithdrawAccount,
  type WithdrawMethod,
} from "@/lib/payouts";

/**
 * POST /api/wallet/withdraw — سحب ذرّي (Serializable بالنية عبر شرط decrement)
 * + طابور تنفيذ (Phase E/E2):
 *   الخصم يبقى فورياً داخل المعاملة (منع إنفاق نفس الدينار مرتين)، لكن
 *   الآن يُنشأ معه WithdrawRequest — الالتزام القابل للتتبّع الذي تعالجه
 *   المحاسبة: paid بمرجع حوالة، rejected يُرجِع المبلغ للمحفظة. وجهة
 *   الحوالة (رقم الحساب) إلزامية الآن — الحوالة اليدوية بلا رقم وجهة
 *   كانت مستحيلة التنفيذ فعلياً.
 */
export async function POST(req: NextRequest) {
  try {
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    const body = await req.json().catch(() => null);
    const amount = Number(body?.amount ?? 0);
    const method = typeof body?.method === "string" ? body.method : "";
    // الوجهة: رقم الحساب (destination) — إلزامي منذ E2 (حوالة بلا وجهة لا تنفَّذ)
    const rawDestination =
      typeof body?.destination === "string" ? body.destination : "";

    if (!Number.isInteger(amount) || amount <= 0 || amount > WITHDRAW_MAX_AMOUNT) {
      return NextResponse.json(
        { error: `مبلغ السحب يجب أن يكون بين 1 و ${formatDZD(WITHDRAW_MAX_AMOUNT)}` },
        { status: 400 }
      );
    }
    if (!(WITHDRAW_METHODS as readonly string[]).includes(method)) {
      return NextResponse.json(
        { error: "وسيلة السحب غير صالحة (baridimob / ccp / bank_card)" },
        { status: 400 }
      );
    }
    if (!rawDestination) {
      return NextResponse.json(
        { error: "وجهة السحب (رقم الحساب) مطلوبة لتنفيذ الحوالة اليدوية" },
        { status: 400 }
      );
    }
    const accountError = validateWithdrawAccount(method as WithdrawMethod, rawDestination);
    if (accountError) {
      return NextResponse.json({ error: accountError }, { status: 400 });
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

    const accountNumber = normalizeAccountNumber(rawDestination);
    const accountName =
      [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
    const accountTail = accountNumber.slice(-4);
    const deadline = new Date(Date.now() + 48 * 60 * 60 * 1000);

    const result = await db.$transaction(async (tx) => {
      const fresh = await tx.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true },
      });
      if (!fresh || fresh.walletBalance < amount) {
        throw new Error(WALLET_INSUFFICIENT);
      }
      // B1: الخصم + سجل WITHDRAWAL عبر سدّ المال الموحّد — شرط الرصيد
      // الكافي حارس rollback على مستوى القيد (MONEY_EVENT_NEGATIVE_BALANCE).
      const { walletBalance: newBalance, transactionId } = await postMoneyEvent(tx, {
        userId: user.id,
        direction: "debit",
        amount,
        transactionType: "WITHDRAWAL",
        note: `سحب عبر ${method} — تحويل يدوي خلال 48 ساعة إلى حساب …${accountTail}`,
        hash: `wd_${Date.now().toString(36)}`,
      });
      // E2: سجل الطابور داخل نفس المعاملة — لا خصم بلا التزام قابل للتتبّع
      const request = await tx.withdrawRequest.create({
        data: {
          userId: user.id,
          amount,
          method,
          accountName,
          accountNumber,
          status: "pending",
          withdrawDeadline: deadline,
          referenceTransactionId: transactionId,
        },
      });
      return { walletBalance: newBalance, withdrawalId: transactionId, requestId: request.id };
    });

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "financial",
          title: "طلب سحب مسجّل",
          message: `طلب سحب ${formatDZD(amount)} عبر ${WITHDRAW_METHOD_LABELS[method] ?? method} إلى الحساب …${accountTail} قيد المعالجة — يُحوَّل خلال 48 ساعة وستُبلّغ بمجرد تنفيذ الحوالة.`,
        },
      })
      .catch((e) =>
        logger.error("api/withdraw notification failed for " + user.id, errorMessage(e))
      );

    return NextResponse.json(
      {
        walletBalance: result.walletBalance,
        withdrawalId: result.withdrawalId,
        requestId: result.requestId,
        deadline: deadline.toISOString(),
      },
      { status: 201 }
    );
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return NextResponse.json({ error: "الرصيد غير كافٍ للسحب" }, { status: 402 });
    }
    logger.error("api/wallet/withdraw", "wallet withdraw error:", { error: errorMessage(e) });
    return NextResponse.json({ error: "تعذّر تنفيذ السحب" }, { status: 500 });
  }
}
