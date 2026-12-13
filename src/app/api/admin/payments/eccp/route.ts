import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { settlePaymentToWallet } from "@/lib/payments/settle";

/**
 * GET  /api/admin/payments/eccp — دفعات e-CCP قائمة التحقق (وضع live).
 * POST /api/admin/payments/eccp — { paymentId, action: "verify" | "reject" }.
 * الرِجل البشرية لمسار النقود: مطابقة كشف الحساب البريدي قبل أي قيد —
 * القيد يظل عبر مسار التسوية الموحد فقط (eccp_admin).
 */
async function requireAdmin(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user || (user.role !== "admin" && user.role !== "staff")) return null;
  return user;
}

export async function GET(req: NextRequest) {
  try {
    const admin = await requireAdmin(req);
    if (!admin) {
      return NextResponse.json({ error: "هذه الواجهة مخصّصة للإدارة" }, { status: 403 });
    }

    // لا علاقة Payment→User في المخطط — جلب المستخدمين على حدة
    const payments = await db.payment.findMany({
      where: { method: "eccp", status: "pending" },
      select: {
        id: true,
        amount: true,
        providerPaymentId: true,
        transferRef: true,
        createdAt: true,
        userId: true,
      },
      orderBy: { createdAt: "asc" },
      take: 100,
    });

    const userIds = [
      ...new Set(payments.map((p) => p.userId).filter((v): v is string => Boolean(v))),
    ];
    const users = userIds.length
      ? await db.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, email: true, firstName: true, lastName: true, username: true },
        })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    return NextResponse.json({
      payments: payments
        .filter((p) => p.transferRef) // المُقدَمة للتحقق فقط (الوصل مسجّل)
        .map((p) => ({
          id: p.id,
          amount: p.amount,
          reference: p.providerPaymentId,
          transferRef: p.transferRef,
          createdAt: p.createdAt.toISOString(),
          requester: (() => {
            const u = p.userId ? userMap.get(p.userId) : null;
            return (
              u?.username ||
              [u?.firstName, u?.lastName].filter(Boolean).join(" ") ||
              u?.email ||
              "—"
            );
          })(),
        })),
    });
  } catch (e) {
    console.error("admin eccp queue error:", e);
    return NextResponse.json({ error: "تعذّر جلب طابور التحقق" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdmin(req);
    if (!admin) {
      return NextResponse.json({ error: "هذه الواجهة مخصّصة للإدارة" }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const paymentId = typeof body?.paymentId === "string" ? body.paymentId : "";
    const action = body?.action === "reject" ? "reject" : body?.action === "verify" ? "verify" : "";

    if (!paymentId || !action) {
      return NextResponse.json(
        { error: "المعطيات ناقصة: paymentId + action (verify|reject)" },
        { status: 400 }
      );
    }

    const payment = await db.payment.findUnique({
      where: { id: paymentId },
      select: { id: true, method: true, status: true, userId: true, transferRef: true },
    });
    if (!payment || payment.method !== "eccp") {
      return NextResponse.json({ error: "دفعة e-CCP غير موجودة" }, { status: 404 });
    }
    if (payment.status !== "pending") {
      return NextResponse.json({ error: `الدفعة ليست قائمة (الحالة: ${payment.status})` }, { status: 409 });
    }
    if (!payment.transferRef) {
      return NextResponse.json({ error: "لم يقدّم المستخدم وصل التحويل بعد" }, { status: 409 });
    }

    if (action === "verify") {
      const result = await settlePaymentToWallet(paymentId, {
        source: "eccp_admin",
        transferRef: payment.transferRef,
      });
      if (result.outcome !== "settled") {
        return NextResponse.json({ error: "تعذّرت التسوية", code: result.outcome }, { status: 409 });
      }
      return NextResponse.json({ mode: "verified", paymentId, walletBalance: result.walletBalance });
    }

    // reject: فشل آمن + إشعار المستخدم — دون لمس المحفظة
    const rejected = await db.payment.updateMany({
      where: { id: paymentId, status: "pending" },
      data: { status: "failed" },
    });
    if (rejected.count === 0) {
      return NextResponse.json({ error: "تعذّر الرفض — الدفعة معالجة سلفاً" }, { status: 409 });
    }
    if (payment.userId) {
      await db.notification
        .create({
          data: {
            userId: payment.userId,
            type: "financial",
            title: "وصل التحويل غير مطابق",
            message: "لم تُطابق دفعتك البريدية كشف الحساب — الدفعة أُلغيت. يمكنك إعادة المحاولة أو مراسلة الدعم.",
          },
        })
        .catch(() => {});
    }
    return NextResponse.json({ mode: "rejected", paymentId });
  } catch (e) {
    console.error("admin eccp verify error:", e);
    return NextResponse.json({ error: "تعذّر تنفيذ التحقق" }, { status: 500 });
  }
}
