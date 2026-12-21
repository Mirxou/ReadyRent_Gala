import { NextRequest, NextResponse } from "next/server";
import { formatDZD } from "@/lib/payments/dzd";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getSessionUser } from "@/lib/session";
import { WALLET_INSUFFICIENT, isWalletInsufficient } from "@/lib/bookings/sentinels";

const MAX_TRANSFER = 10_000; // سقف التحويل — حرفي من القديم

/**
 * POST /api/wallet/transfer — تحويل P2P ذرّي.
 * إصلاح خلل القديم: الواجهة كانت ترسل recipientId والمسار يطلب recipient_id
 * → هنا نقبل التسميتين معاً فلا يتعطل التحويل أبداً.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "سجّل الدخول للتحويل" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const recipientIdRaw =
      (body?.recipientId as string | undefined) ??
      "";
    const recipientEmail =
      typeof body?.recipientEmail === "string"
        ? body.recipientEmail.toLowerCase()
        : "";
    const amount = Number(body?.amount ?? 0);
    const note = typeof body?.note === "string" ? body.note.slice(0, 200) : null;

    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_TRANSFER) {
      return NextResponse.json(
        { error: `مبلغ التحويل يجب أن يكون بين 1 و ${formatDZD(MAX_TRANSFER)}` },
        { status: 400 }
      );
    }

    // حل المستقبِل: id مباشر أو بريد إلكتروني
    let recipient = null;
    if (recipientIdRaw) {
      recipient = await db.user.findUnique({
        where: { id: recipientIdRaw },
        select: { id: true, username: true, firstName: true, email: true, isActive: true },
      });
    } else if (recipientEmail) {
      recipient = await db.user.findUnique({
        where: { email: recipientEmail },
        select: { id: true, username: true, firstName: true, email: true, isActive: true },
      });
    }
    if (!recipient || !recipient.isActive) {
      return NextResponse.json(
        { error: "المستقبِل غير موجود — تحقّق من البريد أو المعرّف" },
        { status: 404 }
      );
    }
    if (recipient.id === user.id) {
      return NextResponse.json(
        { error: "لا يمكن التحويل إلى نفسك" },
        { status: 400 }
      );
    }

    const recipientLabel =
      [recipient.firstName, recipient.username].filter(Boolean).join(" ") ||
      recipient.email;

    const result = await db.$transaction(async (tx) => {
      const fresh = await tx.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true },
      });
      if (!fresh || fresh.walletBalance < amount) {
        throw new Error(WALLET_INSUFFICIENT);
      }
      const sender = await tx.user.update({
        where: { id: user.id, walletBalance: { gte: amount } },
        data: { walletBalance: { decrement: amount } },
      });
      const receiver = await tx.user.update({
        where: { id: recipient.id },
        data: { walletBalance: { increment: amount } },
      });
      await tx.transaction.createMany({
        data: [
          {
            userId: user.id,
            type: "TRANSFER",
            amount,
            referenceId: recipient.id,
            note: `تحويل إلى ${recipientLabel}${note ? ` — ${note}` : ""}`,
          },
          {
            userId: recipient.id,
            type: "INCOME",
            amount,
            referenceId: user.id,
            note: `استلام تحويل من ${[user.firstName, user.username].filter(Boolean).join(" ") || user.email}${note ? ` — ${note}` : ""}`,
          },
        ],
      });
      return { walletBalance: sender.walletBalance, recipientBalance: receiver.walletBalance, recipientId: recipient.id, transferAmount: amount };
    });

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    await db.notification
      .create({
        data: {
          userId: result.recipientId,
          type: "financial",
          title: "تحويل وارد",
          message: `استلمت ${formatDZD(result.transferAmount)} في محفظتك.`,
        },
      })
      .catch((e) =>
        logger.error("api/transfer notification failed for " + result.recipientId, e instanceof Error ? e.message : String(e))
      );

    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return NextResponse.json({ error: "الرصيد غير كافٍ للتحويل" }, { status: 402 });
    }
    logger.error("api/wallet/transfer", "wallet transfer error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "تعذّر تنفيذ التحويل" }, { status: 500 });
  }
}
