// ═══════════════════════════════════════════════════════════════
// STANDARD — سدّ قيد المال الموحّد (Foundation Seam — Phase A/A5)
// postMoneyEvent(tx, event): قيد مالي ذرّي واحد داخل معاملة المستدعي:
//   رصيد المحفظة (credit/debit) + سجل Transaction + PlatformRevenue اختياري.
//
// قواعد المال (غير قابلة للتفاوض):
//   • المبلغ دج صحيح موجب — أي شيء آخر يُرفض قبل لمس القاعدة.
//   • الخصم لا يجوز أن يجعل الرصيد سالباً — MONEY_EVENT_NEGATIVE_BALANCE
//     يتراجع بالمعاملة كاملة (لا رصيد سالب صامت).
//   • PlatformRevenue داخل نفس المعاملة — فشل دفتر الأرباح يتراجع
//     بالحركة كلها (درس A3: لا إيراد ضائع ولا خصم بلا دفتر).
//
// هذا السدّ هو المسار الوحيد لكتابة رصيد المحفظة منذ Phase A-part-2 (B1):
// كل مواقع walletBalance (booking-core، settle، transfer/withdraw،
// insurance/subscription، bundles) تمر عبره — والفاحص الآلي
// scripts/check-money-invariants.mjs + tests/unit/money-invariant.test.ts
// يثبتان صفر كتابات خام خارجه.
// ═══════════════════════════════════════════════════════════════
/** اتجاه الحركة على رصيد المحفظة. */
export type MoneyDirection = "credit" | "debit";

/** قيد إيراد المنصة الاختياري — يُكتب داخل نفس معاملة المستدعي. */
export interface MoneyPlatformRevenueInput {
  source: string;
  /** الافتراضي: مبلغ الحركة نفسه. */
  amount?: number;
  bookingId?: string | null;
  rate?: number | null;
  note?: string | null;
}

export interface PostMoneyEventInput {
  userId: string;
  direction: MoneyDirection;
  /** دج صحيح موجب حصراً. */
  amount: number;
  /** نوع قيد الدفتر: INCOME | EXPENDITURE | DEPOSIT | ESCROW_RELEASED | ... */
  transactionType: string;
  referenceId?: string | null;
  note?: string | null;
  hash?: string | null;
  platformRevenue?: MoneyPlatformRevenueInput | null;
}

export interface PostMoneyEventResult {
  walletBalance: number;
  /** معرّف قيد الدفتر المكتوب — للاستهلاك في استجابات قائمة (مثل withdrawalId). */
  transactionId: string;
}

/**
 * الواجهة الهيكلية الدنيا لمعاملة المستدعي (callback تُمرّر إلى db.$transaction):
 * تقبل عميل Prisma الخام والعميل الموسَّع بدرع bigintReadGuard معاً، على
 * SQLite وPostgreSQL — لأن return type أعمدة المال يختلف بين المخططين
 * (number على SQLite، bigint على PG) والواجهة الهيكلية تقبل الاثنين.
 */
export interface MoneyTx {
  user: {
    update(args: {
      where: { id: string };
      data: { walletBalance: { increment: number } | { decrement: number } };
      select: { walletBalance: true };
    }): Promise<{ walletBalance: number | bigint }>;
  };
  transaction: {
    create(args: {
      data: {
        userId: string;
        type: string;
        amount: number;
        referenceId?: string | null;
        note?: string | null;
        hash?: string;
      };
    }): Promise<{ id: string }>;
  };
  platformRevenue: {
    create(args: {
      data: {
        source: string;
        amount: number;
        bookingId?: string | null;
        rate?: number | null;
        note?: string | null;
      };
    }): Promise<unknown>;
  };
}

/**
 * قيد مالي ذرّي داخل معاملة المستدعي (tx من db.$transaction).
 * يعيد الرصيد الجديد بعد الحركة — فشل أي خطوة يتراجع بالمعاملة كاملة.
 */
export async function postMoneyEvent(
  tx: MoneyTx,
  event: PostMoneyEventInput
): Promise<PostMoneyEventResult> {
  if (!Number.isInteger(event.amount) || event.amount <= 0) {
    throw new Error("MONEY_EVENT_INVALID_AMOUNT");
  }

  const updated = await tx.user.update({
    where: { id: event.userId },
    data: {
      walletBalance:
        event.direction === "credit"
          ? { increment: event.amount }
          : { decrement: event.amount },
    },
    select: { walletBalance: true },
  });

  // حد القراءة الوحيد في السدّ: على PostgreSQL يعيد Prisma الرصيد
  // كـ bigint (Number(bigint) دقيق لأن المال دز صحيح < 2^53)، وعلى
  // SQLite رقم أصلاً فالتحويل لا-عملية. المقارنة والقيمة المرجعة
  // تبقيان number في الحالتين — لا تسريب bigint إلى المستدعين.
  const newBalance = Number(updated.walletBalance);

  if (newBalance < 0) {
    // الرصيد السالب = مال غير موجود — التراجع بالمعاملة كاملة
    throw new Error("MONEY_EVENT_NEGATIVE_BALANCE");
  }

  const ledger = await tx.transaction.create({
    data: {
      userId: event.userId,
      type: event.transactionType,
      amount: event.amount,
      referenceId: event.referenceId ?? null,
      note: event.note ?? null,
      ...(event.hash ? { hash: event.hash } : {}),
    },
  });

  if (event.platformRevenue) {
    await tx.platformRevenue.create({
      data: {
        source: event.platformRevenue.source,
        amount: event.platformRevenue.amount ?? event.amount,
        bookingId: event.platformRevenue.bookingId ?? null,
        rate: event.platformRevenue.rate ?? null,
        note: event.platformRevenue.note ?? null,
      },
    });
  }

  return { walletBalance: newBalance, transactionId: ledger.id };
}
