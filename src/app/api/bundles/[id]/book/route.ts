import { NextRequest, NextResponse } from "next/server";
import { logger, errorMessage } from "@/lib/logger";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth-gate";
import { WALLET_INSUFFICIENT, isWalletInsufficient } from "@/lib/bookings/sentinels";
import { postMoneyEvent } from "@/lib/money/post-money-event";
import { isKycVerified, kycRequiredResponse } from "@/lib/kyc/gate";
import { checkWalletRateLimit } from "@/lib/rate-limiter";
import { ensureContract } from "@/lib/bookings/booking-core";
import { formatDZD } from "@/lib/dzd";

const MAX_DAYS = 365;

/**
 * POST /api/bundles/[id]/book — حجز باقة كاملة بدفعة واحدة من المحفظة.
 *
 * تكييف هادف على نمط القديم: بدل حجزٍ لكل منتج (legacy) ننشئ هنا حجزاً
 * واحداً باسم الباقة (productName = nameAr، productId فارغ لأن الباقة
 * ليست منتجاً واحداً — لا بائع مباشر للباقة في المخطط)، بسعر حساب
 * الباقة (خصم Math.floor كالقديم)، ويُسدَّد فوراً من المحفظة بمعاملة
 * ذرّية: خصم + Payment مكتملة + سجلا EXPENDITURE و ESCROW_HELD +
 * حجز مؤكد (escrowStatus=held) + إشعار + مسودة عقد (ensureContract).
 * الرصيد غير الكافي → 402 برسالة عربية.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // قيم تُحفظ للرسائل خارج نطاق try (المبلغ المطلوب عند نقص الرصيد)
  let neededTotal = 0;
  let neededDays = 1;

  try {
    const { id } = await params;
    const gate = await requireSession(req);
    if (!gate.ok) return gate.response;
    const user = gate.user;

    // ── بوابة KYC (15-KYC-KYB): صرف المحفظة مسار مالي/تعاقدي —
    // لا حركة مال بلا هوية موثّقة (روح 18-05 + 05-01، مواءمة topup/booking-create).
    if (!(await isKycVerified(user.id))) {
      return kycRequiredResponse();
    }

    // حماية من استنزاف المحفظة — 20 عملية/دقيقة (نمط مشتريات المحفظة)
    const rateCheck = await checkWalletRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة جداً — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const days = Number(body?.days);
    const startDateRaw = typeof body?.startDate === "string" ? body.startDate : "";
    const notes = typeof body?.notes === "string" ? body.notes.slice(0, 500) : "";

    if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
      return NextResponse.json(
        { error: `عدد الأيام يجب أن يكون بين 1 و ${MAX_DAYS}` },
        { status: 400 }
      );
    }
    neededDays = days;
    if (!startDateRaw) {
      return NextResponse.json(
        { error: "تاريخ البداية مطلوب (YYYY-MM-DD)" },
        { status: 400 }
      );
    }
    const start = new Date(`${startDateRaw}T00:00:00`);
    if (isNaN(start.getTime())) {
      return NextResponse.json(
        { error: "تاريخ البداية غير صالح" },
        { status: 400 }
      );
    }
    const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
    const startDate = startDateRaw;
    const endDate = end.toISOString().slice(0, 10);

    const bundle = await db.bundle.findUnique({
      where: { id },
      include: {
        items: {
          orderBy: { order: "asc" },
          include: {
            product: { select: { id: true, nameAr: true, name: true, pricePerDay: true } },
          },
        },
      },
    });
    if (!bundle) {
      return NextResponse.json({ error: "الباقة غير موجودة" }, { status: 404 });
    }
    if (bundle.items.length === 0) {
      return NextResponse.json({ error: "الباقة فارغة" }, { status: 400 });
    }

    // سعر الباقة (نفس حساب calculate-price — حرفي من القديم)
    const subtotal = bundle.items.reduce(
      (sum, item) => sum + Number(item.product.pricePerDay) * days,
      0
    );
    const discount = Math.floor((subtotal * bundle.discountPercentage) / 100);
    const total = subtotal - discount;
    neededTotal = total;
    const bundleName = bundle.nameAr || bundle.name;
    const itemsNames = bundle.items
      .map((it) => it.product.nameAr ?? it.product.name)
      .filter(Boolean)
      .join("، ");

    const result = await db.$transaction(async (tx) => {
      const fresh = await tx.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true },
      });
      if (!fresh || fresh.walletBalance < total) {
        throw new Error(WALLET_INSUFFICIENT);
      }

      // حجز واحد باسم الباقة — مؤكد مباشرة لأن السداد تم داخل المعاملة
      // E1 (Phase E): bundleId إلزامي هنا — هو مفتاح توزيع صافي المال
      // على بائعي منتجات الباقة عند تحرير الضمان (releaseEscrowCore).
      const booking = await tx.booking.create({
        data: {
          userId: user.id,
          productId: null, // الباقة ليست منتجاً واحداً — لا بائع مباشر
          bundleId: bundle.id,
          productName: bundleName,
          productImage: bundle.image,
          startDate,
          endDate,
          totalPrice: total,
          status: "confirmed",
          escrowStatus: "held",
          quantity: 1,
          notes: `باقة: ${bundleName} (${bundle.items.length} منتجات: ${itemsNames})${notes ? `. ${notes}` : ""}`,
        },
      });

      // B1: الخصم + سجل EXPENDITURE عبر سدّ المال الموحّد
      // (النوتة والمرجع حرفيّان من القديم) — الرصيد السالب مستحيل الآن.
      const { walletBalance: newBalance } = await postMoneyEvent(tx, {
        userId: user.id,
        direction: "debit",
        amount: total,
        transactionType: "EXPENDITURE",
        referenceId: booking.id,
        note: `حجز باقة «${bundleName}» — ${days} ${days === 1 ? "يوم" : "أيام"}${discount > 0 ? ` (بعد خصم ${formatDZD(discount)})` : ""}`,
      });

      const payment = await tx.payment.create({
        data: {
          userId: user.id,
          bookingId: booking.id,
          amount: total,
          method: "wallet",
          status: "completed",
          escrowStatus: "held",
          requires3DSecure: false,
        },
      });

      // سجل ESCROW_HELD — توثيح احتجاز الضمان (بلا حركة رصيد جديدة)
      await tx.transaction.create({
        data: {
          userId: user.id,
          type: "ESCROW_HELD",
          amount: total,
          referenceId: booking.id,
          note: `احتجاز ${formatDZD(total)} في الضمان لحجز باقة «${bundleName}»`,
        },
      });

      return { booking, payment, walletBalance: newBalance, userId: user.id, itemsCount: bundle.items.length, days, bundleName };
    });

    // سياسة الإشعارات المالية (AGENTS.md): best-effort خارج المعاملة.
    await db.notification
      .create({
        data: {
          userId: result.userId,
          type: "booking",
          title: "تم إنشاء حجز الباقة",
          message: `تم حجز باقة "${result.bundleName}" بنجاح (${result.itemsCount} منتجات) لمدة ${result.days} ${result.days === 1 ? "يوم" : "أيام"} — المبلغ: ${formatDZD(Number(result.payment.amount))} محتجز في الضمان.`,
        },
      })
      .catch((e) =>
        logger.error("api/bundle-book notification failed for " + result.userId, errorMessage(e))
      );

    // مسودة العقد خارج المعاملة (قراءة صافية — آمنة، نمط booking-core)
    const contract = await ensureContract(result.booking.id).catch((e) => logger.error("api/ensureContract failed for " + result.booking.id, errorMessage(e)));

    return NextResponse.json(
      {
        booking: {
          id: result.booking.id,
          productName: result.booking.productName,
          startDate,
          endDate,
          totalPrice: total,
          status: result.booking.status,
          escrowStatus: result.booking.escrowStatus,
        },
        days,
        subtotal,
        discount,
        total,
        walletBalance: result.walletBalance,
        contractId: contract?.id ?? null,
      },
      { status: 201 }
    );
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return NextResponse.json(
        {
          error: `رصيد المحفظة غير كافٍ — المطلوب ${formatDZD(neededTotal)} لحجز الباقة (${neededDays} ${neededDays === 1 ? "يوم" : "أيام"} مع الخصم)`,
          code: "INSUFFICIENT_FUNDS",
        },
        { status: 402 }
      );
    }
    logger.error("api/bundles/[id]/book", "bundle book error:", { error: errorMessage(e) });
    return NextResponse.json(
      { error: "تعذّر حجز الباقة — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
