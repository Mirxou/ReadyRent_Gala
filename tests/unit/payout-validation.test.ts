// ═══════════════════════════════════════════════════════════════
// E2 — اختبارات تحقق حسابات السحب وآلة حالاته (src/lib/payouts.ts)
// خالصة، بالمللي ثانية، بلا DB. العقود التي تثبتها:
//   • الحساب يُطبَّع من مسافات/شرطات قبل التحقق (لصق البشر).
//   • CCP: 8–20 رقماً؛ RIP/RIB: 20 رقماً حصراً؛ أرقام فقط.
//   • آلة الحالات: approve من pending حصراً؛ reject/mark_paid من
//     pending+approved؛ paid/rejected نهائية بلا مخرج.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  normalizeAccountNumber,
  validateWithdrawAccount,
  WITHDRAW_TRANSITIONS,
  WITHDRAW_MAX_AMOUNT,
} from "@/lib/payouts";

describe("normalizeAccountNumber — تطبيع لصق البشر", () => {
  test("مسافات وشرطات تُزال", () => {
    expect(normalizeAccountNumber("0012345 678")).toBe("0012345678");
    expect(normalizeAccountNumber("00799999-0012345678-91")).toBe(
      "00799999001234567891"
    );
    expect(normalizeAccountNumber("  12345678  ")).toBe("12345678");
  });
});

describe("validateWithdrawAccount — قواعد الحسابات الجزائرية", () => {
  test("CCP: 8 أرقام كحد أدنى صالح", () => {
    expect(validateWithdrawAccount("ccp", "12345678")).toBeNull();
  });

  test("CCP: أقل من 8 مرفوض برسالة عربية", () => {
    const err = validateWithdrawAccount("ccp", "1234567");
    expect(err).toContain("CCP");
    expect(err).not.toBeNull();
  });

  test("CCP: أكثر من 20 مرفوض", () => {
    expect(validateWithdrawAccount("ccp", "123456789012345678901")).not.toBeNull();
  });

  test("baridimob: RIP = 20 رقماً حصراً", () => {
    expect(validateWithdrawAccount("baridimob", "00799999001234567891")).toBeNull();
    expect(validateWithdrawAccount("baridimob", "00799999001234567")).not.toBeNull();
  });

  test("bank_card: RIB = 20 رقماً حصراً", () => {
    expect(validateWithdrawAccount("bank_card", "00799999001234567891")).toBeNull();
    expect(validateWithdrawAccount("bank_card", "12345678")).not.toBeNull();
  });

  test("غير الأرقام مرفوض قبل أي قاعدة طول", () => {
    expect(validateWithdrawAccount("ccp", "1234abcd")).toContain("أرقاماً");
    expect(validateWithdrawAccount("baridimob", "12.34")).toContain("أرقاماً");
  });

  test("التطبيع مدمج في التحقق — لصق بمسافات يمرّ إن صح", () => {
    expect(
      validateWithdrawAccount("baridimob", "0079 9999 0012 3456 7891")
    ).toBeNull();
  });

  test("سقف السحب كما هو من القديم (50,000 دج)", () => {
    expect(WITHDRAW_MAX_AMOUNT).toBe(50_000);
  });
});

describe("WITHDRAW_TRANSITIONS — آلة حالات طلب السحب", () => {
  test("approve من pending حصراً", () => {
    expect(WITHDRAW_TRANSITIONS.approve).toEqual(["pending"]);
  });

  test("reject من pending + approved (المبلغ يُرتجع دائماً)", () => {
    expect([...WITHDRAW_TRANSITIONS.reject].sort()).toEqual(["approved", "pending"]);
  });

  test("mark_paid من pending + approved", () => {
    expect([...WITHDRAW_TRANSITIONS.mark_paid].sort()).toEqual(["approved", "pending"]);
  });

  test("الحالات النهائية (paid/rejected) ليست مصدراً لأي انتقال", () => {
    for (const sources of Object.values(WITHDRAW_TRANSITIONS)) {
      expect(sources).not.toContain("paid");
      expect(sources).not.toContain("rejected");
    }
  });
});
