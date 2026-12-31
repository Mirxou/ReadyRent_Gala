// ═══════════════════════════════════════════════════════════════
// STANDARD — مسار تسوية بوابة الدفع الوحيدة (Chargily Pay)
// المبدأ: بوابة واحدة لكل وسائل الدفع — لا تشتيت في المال.
// النظام لا يقرر وحده أن مالاً قد وصل. كل دينار يدخل المحفظة
// لا يُقيَّد إلا عبر settlePaymentToWallet — المسار الوحيد المُدقَّق،
// ويُستدعى حصراً من:
//   (1) webhook Chargily موقّعة (HMAC) — بطاقات CIB/EDAHABIA
//   (2) تأكيد مزوّد وضع الاختبار (مصنّف صريحاً — ممنوع في الإنتاج)
// المبلغ يُقرأ دائماً من سجل الدفعة الخادمي، لا من العميل.
// ═══════════════════════════════════════════════════════════════
import { db } from "@/lib/db";
import { logger, errorMessage } from "@/lib/logger";
import { formatDZD } from "@/lib/dzd";
import { postMoneyEvent } from "@/lib/money/post-money-event";

export type SettleSource = "chargily_webhook" | "sandbox_card";

export type SettleResult =
  | { outcome: "settled"; paymentId: string; amount: number; walletBalance: number }
  | { outcome: "already_settled"; paymentId: string }
  | { outcome: "not_settleable"; paymentId: string; status: string | null };

const SOURCE_LABELS: Record<SettleSource, string> = {
  chargily_webhook: "Chargily Pay (بطاقة CIB/EDAHABIA)",
  sandbox_card: "حدث مزوّد محاكى (بيئة تجريبية)",
};

function buildNote(source: SettleSource, providerRef: string | null): string {
  const parts = [`تعبئة المحفظة عبر ${SOURCE_LABELS[source]}`];
  if (providerRef) parts.push(`مرجع ${providerRef}`);
  return parts.join(" · ");
}

/**
 * قيد رصيد المحفظة من دفعة البوابة — ذرّي ومُتماثل (idempotent):
 * حارس `status: "pending"` داخل المعاملة يضمن أن تسليمات webhook
 * المتزامنة/المكرّرة تُقيَّد مرة واحدة فقط، وأن أي دفعة خارج حالة
 * القيد لا تلمس المحفظة أبداً.
 */
export async function settlePaymentToWallet(
  paymentId: string,
  context: { source: SettleSource }
): Promise<SettleResult> {
  const txResult: SettleResult = await db.$transaction(async (tx) => {
    // 1) استئثار الدفعة: pending → completed (الشرط ذاته هو القفل)
    const claimed = await tx.payment.updateMany({
      where: { id: paymentId, status: "pending" },
      data: {
        status: "completed",
        verifiedAt: new Date(),
      },
    });

    if (claimed.count === 0) {
      const existing = await tx.payment.findUnique({
        where: { id: paymentId },
        select: { status: true },
      });
      return existing?.status === "completed"
        ? { outcome: "already_settled", paymentId }
        : { outcome: "not_settleable", paymentId, status: existing?.status ?? null };
    }

    // 2) قراءة المبلغ من السجل الخادمي (لا مدخل من العميل)
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      select: { userId: true, amount: true, method: true, providerPaymentId: true },
    });

    if (!payment?.userId) {
      // دفعة بلا مالك — فشل آمن بدل قيد يتيم
      await tx.payment.update({ where: { id: paymentId }, data: { status: "failed" } });
      return { outcome: "not_settleable", paymentId, status: "failed" };
    }

    // 3) قيد الرصيد + سجل DEPOSIT — عبر سدّ المال الموحّد postMoneyEvent
    // (B1/Phase A-part-2): رصيد + دفتر في قيد ذرّي واحد بنفس النوتة والهاش حرفياً.
    // (الإشعار best-effort خارج المعاملة — انظر كتلة الإشعار أدناه)
    const { walletBalance } = await postMoneyEvent(tx, {
      userId: payment.userId,
      direction: "credit",
      amount: Number(payment.amount), // Number(): درع Phase L — bigint على مخطط PG
      transactionType: "DEPOSIT",
      referenceId: paymentId,
      note: buildNote(context.source, payment.providerPaymentId),
      hash: `${context.source}_${paymentId}`,
    });

    return {
      outcome: "settled",
      paymentId,
      amount: Number(payment.amount), // Number(): درع Phase L
      walletBalance,
    };
  });

  // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة —
  // فشل الإشعار لا يُبطل تسوية الدفعة. الإشعار للقيد الفعلي فقط
  // (outcome === "settled") — already_settled/not_settleable لا يصدران
  // «أُضيف المبلغ» زائفاً ضد عقد التماثل الموثق. قراءة الدفعة بعد الالتزام.
  if (txResult.outcome !== "settled") {
    return txResult;
  }
  const settled = await db.payment.findUnique({
    where: { id: paymentId },
    select: { userId: true, amount: true, method: true, providerPaymentId: true },
  });
  const settledUserId: string | null = settled ? settled.userId : null;
  const settledAmount: number = settled ? Number(settled.amount) : 0; // Number(): درع Phase L
  if (settledUserId) {
    await db.notification
      .create({
        data: {
          userId: settledUserId,
          type: "financial",
          title: "تمت التعبئة",
          message: `أُضيف ${formatDZD(settledAmount)} إلى محفظتك عبر ${SOURCE_LABELS[context.source]}.`,
        },
      })
      .catch((e) => logger.error("notification failed for payment " + paymentId, errorMessage(e)));
  }

  return txResult;
}
