// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — مسار تسوية المزوّد (Sovereign Payment Rails)
// المبدأ: النظام لا يقرر وحده أن مالاً قد وصل. كل دينار يدخل المحفظة
// لا يُقيَّد إلا عبر settlePaymentToWallet — المسار الوحيد المُدقَّق،
// ويُستدعى حصراً من:
//   (1) webhook Chargily موقّعة (HMAC) — بطاقات CIB/EDAHABIA
//   (2) تأكيد e-CCP — حوالة بريدية بمرجع فريد + وصل تحويل
//   (3) تأكيد مزوّد وضع الاختبار (مصنّف صريحاً — ممنوع في الإنتاج)
// المبلغ يُقرأ دائماً من سجل الدفعة الخادمي، لا من العميل.
// ═══════════════════════════════════════════════════════════════
import { db } from "@/lib/db";

export type SettleSource =
  | "chargily_webhook"
  | "eccp_auto"
  | "eccp_admin"
  | "sandbox_card";

export type SettleResult =
  | { outcome: "settled"; paymentId: string; amount: number; walletBalance: number }
  | { outcome: "already_settled"; paymentId: string }
  | { outcome: "not_settleable"; paymentId: string; status: string | null };

const SOURCE_LABELS: Record<SettleSource, string> = {
  chargily_webhook: "Chargily Pay (بطاقة CIB/EDAHABIA)",
  eccp_auto: "حوالة بريدية e-CCP — تحقق تلقائي (وضع تجريبي)",
  eccp_admin: "حوالة بريدية e-CCP — تحقق إداري",
  sandbox_card: "حدث مزوّد محاكى (بيئة تجريبية)",
};

function buildNote(
  source: SettleSource,
  providerRef: string | null,
  transferRef: string | null
): string {
  const parts = [`تعبئة المحفظة عبر ${SOURCE_LABELS[source]}`];
  if (providerRef) parts.push(`مرجع ${providerRef}`);
  if (transferRef) parts.push(`وصل ${transferRef}`);
  return parts.join(" · ");
}

/**
 * قيد رصيد المحفظة من دفعة مزوّد — ذرّي ومُتماثل (idempotent):
 * حارس `status: "pending"` داخل المعاملة يضمن أن تسليمات webhook
 * المتزامنة/المكرّرة تُقيَّد مرة واحدة فقط، وأن أي دفعة خارج حالة
 * القيد لا تلمس المحفظة أبداً.
 */
export async function settlePaymentToWallet(
  paymentId: string,
  context: { source: SettleSource; transferRef?: string | null }
): Promise<SettleResult> {
  const transferRef = context.transferRef?.trim() || null;

  return db.$transaction(async (tx) => {
    // 1) استئثار الدفعة: pending → completed (الشرط ذاته هو القفل)
    const claimed = await tx.payment.updateMany({
      where: { id: paymentId, status: "pending" },
      data: {
        status: "completed",
        verifiedAt: new Date(),
        ...(transferRef ? { transferRef } : {}),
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

    // 3) قيد الرصيد + سجل DEPOSIT + إشعار — في المعاملة ذاتها
    const updated = await tx.user.update({
      where: { id: payment.userId },
      data: { walletBalance: { increment: payment.amount } },
      select: { walletBalance: true },
    });

    await tx.transaction.create({
      data: {
        userId: payment.userId,
        type: "DEPOSIT",
        amount: payment.amount,
        referenceId: paymentId,
        note: buildNote(context.source, payment.providerPaymentId, transferRef),
        hash: `${context.source}_${paymentId}`,
      },
    });

    await tx.notification.create({
      data: {
        userId: payment.userId,
        type: "financial",
        title: "تمت التعبئة",
        message: `أُضيف ${payment.amount.toLocaleString("ar-DZ")} دج إلى محفظتك عبر ${SOURCE_LABELS[context.source]}.`,
      },
    });

    return {
      outcome: "settled",
      paymentId,
      amount: payment.amount,
      walletBalance: updated.walletBalance,
    };
  });
}
