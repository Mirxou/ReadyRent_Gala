import { canManageVendorArea, isAdmin } from "@/lib/roles";
import { formatDZD } from "@/lib/payments/dzd";
import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { WALLET_INSUFFICIENT, isWalletInsufficient } from "@/lib/bookings/sentinels";
import { checkPaymentRateLimit } from "@/lib/rate-limiter";
import {
  isKycVerified,
  kycRequiredResponse,
  kybRequiredResponse,
} from "@/lib/kyc/kyc-gate";
import { PAYOUT_STATUS_LABELS_AR } from "@/lib/status-labels";

// ═══════════════════════════════════════════════════════════════
// محرّك طلبات السحب (منقول من القديم + lib/payouts.ts):
// Chargily لا يوفّر Payout API → السحب مسار بشري تُمسكه المحاسبة هنا:
//   · كل دينار يحق للبائع سحبه صادر من PayoutRecord (status != failed)
//   · كل دينار ملتزم بمغادرة الحساب هو PayoutRequest (status != rejected)
//   · المتاح = المكتسب − الملتزم — يُعاد حسابه داخل معاملة الإنشاء نفسها
// ═══════════════════════════════════════════════════════════════

const MIN_PAYOUT_AMOUNT = 1000; // دج — حد أدنى يليق بتكلفة التحويل اليدوي
const MAX_PAYOUT_AMOUNT = 1_000_000; // دج — سقف الطلب الواحد

const PAYOUT_METHODS = ["ccp", "baridimob", "rib"] as const;
type PayoutMethod = (typeof PAYOUT_METHODS)[number];

const PAYOUT_METHOD_LABELS: Record<string, string> = {
  ccp: "حساب بريدي (CCP)",
  baridimob: "باريدي موب (RIP)",
  rib: "حساب بنكي (RIB)",
};


function isPayoutMethod(value: unknown): value is PayoutMethod {
  return typeof value === "string" && (PAYOUT_METHODS as readonly string[]).includes(value);
}

/** تنظيف رقم الحساب — البشر يلصقونه بمسافات وشرطات. */
function normalizeAccountNumber(raw: string): string {
  return raw.replace(/[\s-]/g, "");
}

/** تحقق رقم الحساب حسب الطريقة — يعيد رسالة عربية عند الخطأ. */
function validateAccountNumber(method: PayoutMethod, raw: string): string | null {
  const normalized = normalizeAccountNumber(raw);
  if (!/^\d+$/.test(normalized)) {
    return "رقم الحساب يجب أن يحتوي أرقاماً فقط";
  }
  if (method === "ccp") {
    if (normalized.length < 8 || normalized.length > 20) {
      return "رقم الحساب البريدي (CCP) يجب أن يكون بين 8 و 20 رقماً";
    }
  } else if (normalized.length !== 20) {
    return method === "baridimob"
      ? "رقم RIP (باريدي موب) يجب أن يكون 20 رقماً"
      : "رقم RIB يجب أن يكون 20 رقماً";
  }
  return null;
}

/** GET /api/vendors/payout-requests — رصيد السحب + طلباتي. */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageVendorArea(user.role)) {
      return NextResponse.json(
        { error: "طلبات السحب مخصّصة للبائعين" },
        { status: 403 }
      );
    }

    // البائع الحقيقي يُربط عبر userId؛ المدير يرى أول متجر (وضع إشراف)
    let vendor = await db.vendor.findFirst({
      where: { userId: user.id },
      select: { id: true, nameAr: true },
    });
    if (!vendor && isAdmin(user.role)) {
      vendor = await db.vendor.findFirst({
        orderBy: { trustScore: "desc" },
        select: { id: true, nameAr: true },
      });
    }
    if (!vendor) {
      return NextResponse.json(
        { error: "لم يتم ربط حسابك بمتجر — تواصل مع الإدارة" },
        { status: 404 }
      );
    }

    const [earnedAgg, committedAgg, paidAgg, pendingCount, requests, freshUser] =
      await Promise.all([
        db.payoutRecord.aggregate({
          _sum: { amount: true },
          where: { vendorId: vendor.id, status: { not: "failed" } },
        }),
        db.payoutRequest.aggregate({
          _sum: { amount: true },
          where: { vendorId: vendor.id, status: { not: "rejected" } },
        }),
        db.payoutRequest.aggregate({
          _sum: { amount: true },
          where: { vendorId: vendor.id, status: "paid" },
        }),
        db.payoutRequest.count({
          where: { vendorId: vendor.id, status: "pending" },
        }),
        db.payoutRequest.findMany({
          where: { vendorId: vendor.id },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        db.user.findUnique({
          where: { id: user.id },
          select: { walletBalance: true },
        }),
      ]);

    const earned = earnedAgg._sum.amount ?? 0;
    const committed = committedAgg._sum.amount ?? 0;

    return NextResponse.json({
      vendor: { id: vendor.id, nameAr: vendor.nameAr },
      balance: {
        earned,
        committed,
        available: Math.max(0, earned - committed),
        withdrawn: paidAgg._sum.amount ?? 0,
        pendingRequests: pendingCount,
      },
      walletBalance: freshUser?.walletBalance ?? user.walletBalance,
      minPayout: MIN_PAYOUT_AMOUNT,
      maxPayout: MAX_PAYOUT_AMOUNT,
      methods: PAYOUT_METHODS.map((m) => ({
        id: m,
        labelAr: PAYOUT_METHOD_LABELS[m],
      })),
      requests: requests.map((r) => ({
        id: r.id,
        amount: r.amount,
        method: r.method,
        methodLabelAr:
          (r.method && PAYOUT_METHOD_LABELS[r.method]) || r.method || "—",
        accountName: r.accountName,
        accountNumber: r.accountNumber,
        status: r.status,
        statusLabelAr: PAYOUT_STATUS_LABELS_AR[r.status] ?? r.status,
        adminNote: r.adminNote,
        transferRef: r.transferRef,
        processedAt: r.processedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    logger.error("api/api/vendors/payout-requests", "payout requests GET error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر تحميل طلبات السحب — حاول لاحقاً" },
      { status: 500 }
    );
  }
}

/** POST /api/vendors/payout-requests — إنشاء طلب سحب جديد. */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return NextResponse.json({ error: "غير مصرّح" }, { status: 401 });
    }
    if (!canManageVendorArea(user.role)) {
      return NextResponse.json(
        { error: "طلبات السحب مخصّصة للبائعين" },
        { status: 403 }
      );
    }

    // 10 طلبات/دقيقة — بديل طبقة الختم الثنائي (idempotency) الغائبة هنا
    const rateCheck = await checkPaymentRateLimit(user.id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "طلبات كثيرة جداً — انتظر قليلاً ثم أعد المحاولة" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const amount = Number(body?.amount);
    const method = body?.method;

    // الوجهة: حقل واحد (destination) — camelCase حصراً (بدون قيود
    // snake_case القديمة: لا مرسل ولا اختبار يرسلها).
    const rawDestination =
      typeof body?.destination === "string" ? body.destination : "";
    const providedAccountName = "";

    // ── التحقق من المدخلات ──
    if (!Number.isInteger(amount) || amount < MIN_PAYOUT_AMOUNT) {
      return NextResponse.json(
        { error: `أدنى مبلغ للسحب هو ${formatDZD(MIN_PAYOUT_AMOUNT)}` },
        { status: 400 }
      );
    }
    if (amount > MAX_PAYOUT_AMOUNT) {
      return NextResponse.json(
        {
          error: `أقصى مبلغ للسحب في الطلب الواحد هو ${formatDZD(MAX_PAYOUT_AMOUNT)}`,
        },
        { status: 400 }
      );
    }
    if (!isPayoutMethod(method)) {
      return NextResponse.json(
        { error: "طريقة السحب غير صالحة (ccp | baridimob | rib)" },
        { status: 400 }
      );
    }
    if (!rawDestination) {
      return NextResponse.json(
        { error: "وجهة السحب (رقم الحساب) مطلوبة" },
        { status: 400 }
      );
    }

    const accountError = validateAccountNumber(method, rawDestination);
    if (accountError) {
      return NextResponse.json({ error: accountError }, { status: 400 });
    }

    const vendor = await db.vendor.findFirst({
      where: { userId: user.id },
      select: { id: true, nameAr: true, kybStatus: true },
    });
    if (!vendor) {
      return NextResponse.json(
        { error: "لم يتم ربط حسابك بمتجر — تواصل مع الإدارة" },
        { status: 404 }
      );
    }

    // ── بوابة KYC + KYB المزدوجة (15-KYC-KYB-ACTIVATION) ──
    // سحب البائع = أموال تخرج من المنصة إلى حساب تجاري:
    // 1) هوية الشخص موثّقة (KYC — روح 05-01)
    // 2) الكيان التجاري موثّق (KYB — RC/NIF عبر مسار المراجعة)
    if (!(await isKycVerified(user.id))) {
      return kycRequiredResponse();
    }
    if (vendor.kybStatus !== "verified") {
      return kybRequiredResponse();
    }

    const accountNumber = normalizeAccountNumber(rawDestination);
    // اسم صاحب الحساب: مقدَّم صراحة أو اسم البائع/المستخدم (تلقائي)
    const accountName =
      providedAccountName ||
      vendor.nameAr ||
      [user.firstName, user.lastName].filter(Boolean).join(" ") ||
      user.email;

    // ── إنشاء ذرّي: الرصيد المتاح يُعاد حسابه داخل المعاملة نفسها ──
    // (طلبان متزامنان لا يمكنهما إنفاق نفس الدينار مرتين — حرفي من القديم)
    const created = await db.$transaction(async (tx) => {
      const [earnedAgg, committedAgg] = await Promise.all([
        tx.payoutRecord.aggregate({
          _sum: { amount: true },
          where: { vendorId: vendor.id, status: { not: "failed" } },
        }),
        tx.payoutRequest.aggregate({
          _sum: { amount: true },
          where: { vendorId: vendor.id, status: { not: "rejected" } },
        }),
      ]);

      const earned = earnedAgg._sum.amount ?? 0;
      const committed = committedAgg._sum.amount ?? 0;
      const available = Math.max(0, earned - committed);

      if (amount > available) {
        throw new Error(WALLET_INSUFFICIENT);
      }

      const request = await tx.payoutRequest.create({
        data: {
          vendorId: vendor.id,
          userId: user.id,
          amount,
          method,
          accountName,
          accountNumber,
          status: "pending",
        },
      });

      return { request, available };
    });

    // إشعار فوري للبائع (قناة التطبيق — بديل بريد القديم الاختياري)
    await db.notification
      .create({
        data: {
          userId: user.id,
          type: "financial",
          title: "تم استلام طلب السحب",
          message: `تم استلام طلب سحب بقيمة ${formatDZD(amount)} إلى ${PAYOUT_METHOD_LABELS[method]} (الحساب: ${accountNumber}). ستتم مراجعته وتحويله من قبل الإدارة في أقرب وقت.`,
        },
      })
      .catch(() => null);

    return NextResponse.json(
      {
        request: {
          id: created.request.id,
          amount: created.request.amount,
          method: created.request.method,
          status: created.request.status,
        },
        availableAfter: created.available - amount,
      },
      { status: 201 }
    );
  } catch (e) {
    if (e instanceof Error && isWalletInsufficient(e)) {
      return NextResponse.json(
        { error: "الرصيد المتاح غير كافٍ لهذا الطلب" },
        { status: 400 }
      );
    }
    logger.error("api/api/vendors/payout-requests", "payout request POST error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "حدث خطأ أثناء إنشاء طلب السحب — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
