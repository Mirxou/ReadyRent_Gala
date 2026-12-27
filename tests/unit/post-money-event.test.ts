// ═══════════════════════════════════════════════════════════════
// A5 — اختبارات وحدة سدّ قيد المال postMoneyEvent (بلا DB — stub tx)
// يثبت عقد السدّ: رفض المبالغ غير الصالحة قبل لمس القاعدة، منع الرصيد
// السالب، وكتابة Transaction + PlatformRevenue الاختياري داخل نفس tx.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import type { Prisma } from "@prisma/client";
import { postMoneyEvent } from "@/lib/money/post-money-event";

/** عميل معاملة وهمي — يسجل النداءات ويحاكي الرصيد. */
function makeStubTx(startBalance: number) {
  const calls: string[] = [];
  let balance = startBalance;
  const tx = {
    user: {
      update: async (args: { data: { walletBalance: unknown } }) => {
        calls.push("user.update");
        const op = args.data.walletBalance as
          | { increment?: number; decrement?: number }
          | undefined;
        if (op?.increment !== undefined) balance += op.increment;
        if (op?.decrement !== undefined) balance -= op.decrement;
        return { walletBalance: balance };
      },
    },
    transaction: {
      create: async (args: { data: { type: string; amount: number } }) => {
        calls.push(`transaction.create:${args.data.type}:${args.data.amount}`);
        return { id: "tx_stub" };
      },
    },
    platformRevenue: {
      create: async (args: { data: { source: string; amount: number } }) => {
        calls.push(`platformRevenue.create:${args.data.source}:${args.data.amount}`);
        return { id: "rev_stub" };
      },
    },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, calls, balanceOf: () => balance };
}

describe("postMoneyEvent — عقد المبالغ الصالحة", () => {
  test("المبلغ غير الصحيح يُرفض قبل أي لمسة قاعدة", async () => {
    const { tx, calls } = makeStubTx(1000);
    for (const bad of [0, -100, 10.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        postMoneyEvent(tx, {
          userId: "u1",
          direction: "credit",
          amount: bad,
          transactionType: "INCOME",
        })
      ).rejects.toThrow("MONEY_EVENT_INVALID_AMOUNT");
    }
    expect(calls.length).toBe(0); // لم تُلمَس القاعدة إطلاقاً
  });

  test("credit: رصيد + قيد دفتر داخل tx — بلا PlatformRevenue", async () => {
    const { tx, calls, balanceOf } = makeStubTx(1000);
    const result = await postMoneyEvent(tx, {
      userId: "u1",
      direction: "credit",
      amount: 500,
      transactionType: "DEPOSIT",
      referenceId: "pay_1",
      note: "تعبئة",
      hash: "chargily_webhook_pay_1",
    });
    expect(result.walletBalance).toBe(1500);
    expect(balanceOf()).toBe(1500);
    expect(calls).toEqual([
      "user.update",
      "transaction.create:DEPOSIT:500",
    ]);
  });

  test("debit: رصيد − قيد دفتر — والرصيد يبقى غير سالب", async () => {
    const { tx, calls } = makeStubTx(1000);
    const result = await postMoneyEvent(tx, {
      userId: "u1",
      direction: "debit",
      amount: 1000,
      transactionType: "EXPENDITURE",
    });
    expect(result.walletBalance).toBe(0);
    expect(calls).toContain("transaction.create:EXPENDITURE:1000");
  });
});

describe("postMoneyEvent — حارس الرصيد السالب", () => {
  test("الخصم فوق الرصيد يرمي MONEY_EVENT_NEGATIVE_BALANCE", async () => {
    const { tx, calls } = makeStubTx(300);
    await expect(
      postMoneyEvent(tx, {
        userId: "u1",
        direction: "debit",
        amount: 500,
        transactionType: "EXPENDITURE",
      })
    ).rejects.toThrow("MONEY_EVENT_NEGATIVE_BALANCE");
    // قيد الدفتر لم يُكتب — الفشل يوقف السلسلة (تراجع المعاملة في الاستخدام الحقيقي)
    expect(calls.filter((c) => c.startsWith("transaction.create")).length).toBe(0);
  });
});

describe("postMoneyEvent — PlatformRevenue داخل نفس المعاملة", () => {
  test("يُكتب بنفس مبلغ الحركة افتراضياً", async () => {
    const { tx, calls } = makeStubTx(1000);
    await postMoneyEvent(tx, {
      userId: "u1",
      direction: "debit",
      amount: 700,
      transactionType: "EXPENDITURE",
      platformRevenue: { source: "insurance", bookingId: null },
    });
    expect(calls).toContain("platformRevenue.create:insurance:700");
  });

  test("مبلغ/نسبة/ملاحظة صريحة تُمرَّر كما هي", async () => {
    const { tx, calls } = makeStubTx(10_000);
    await postMoneyEvent(tx, {
      userId: "u1",
      direction: "credit",
      amount: 4000,
      transactionType: "INCOME",
      platformRevenue: {
        source: "commission",
        amount: 400,
        rate: 10,
        bookingId: "bk_1",
        note: "عمولة",
      },
    });
    expect(calls).toContain("platformRevenue.create:commission:400");
  });

  test("بلا platformRevenue → لا قيد إيراد", async () => {
    const { tx, calls } = makeStubTx(1000);
    await postMoneyEvent(tx, {
      userId: "u1",
      direction: "credit",
      amount: 100,
      transactionType: "INCOME",
    });
    expect(calls.filter((c) => c.startsWith("platformRevenue")).length).toBe(0);
  });
});
