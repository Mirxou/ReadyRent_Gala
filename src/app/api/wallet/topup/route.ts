import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

const MIN_TOPUP = 500;
const MAX_TOPUP = 100_000; // سقف الدفعة الواحدة — حرفي من القديم

/**
 * POST /api/wallet/topup — تعبئة المحفظة عبر بوابة الدفع (وضع الاختبار).
 * يحاكي جلسة Chargily (CIB/EDAHABIA) بلا مفتاح خارجي في بيئة التجربة:
 * ينشئ دفعة card مكتملة + يعتمر الرصيد ذرّياً + سجل DEPOSIT + إشعار.
 * الإشارة في الإنتاج: استبدال المحاكاة بـ checkout_url حقيقي + webhook.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول لتعبئة المحفظة" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const amount = Number(body?.amount ?? 0);
    if (!Number.isInteger(amount) || amount < MIN_TOPUP || amount > MAX_TOPUP) {
      return NextResponse.json(
        { error: `المبلغ يجب أن يكون بين ${MIN_TOPUP.toLocaleString("ar-DZ")} و ${MAX_TOPUP.toLocaleString("ar-DZ")} دج` },
        { status: 400 }
      );
    }

    const result = await db.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          userId: user.id,
          amount,
          method: "card",
          status: "completed",
          escrowStatus: null,
          requires3DSecure: true,
          providerPaymentId: `sim_${Date.now().toString(36)}`,
        },
      });
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { walletBalance: { increment: amount } },
      });
      await tx.transaction.create({
        data: {
          userId: user.id,
          type: "DEPOSIT",
          amount,
          referenceId: payment.id,
          note: "تعبئة محفظة عبر بطاقة CIB/EDAHABIA (وضع الاختبار)",
        },
      });
      await tx.notification.create({
        data: {
          userId: user.id,
          type: "financial",
          title: "تمت التعبئة",
          message: `أُضيف ${amount.toLocaleString("ar-DZ")} دج إلى محفظتك عبر البطاقة.`,
        },
      });
      return { paymentId: payment.id, walletBalance: updated.walletBalance };
    });

    return NextResponse.json(result);
  } catch (e) {
    console.error("wallet topup error:", e);
    return NextResponse.json({ error: "تعذّر تنفيذ التعبئة" }, { status: 500 });
  }
}
