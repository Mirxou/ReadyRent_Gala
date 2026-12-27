// ═══════════════════════════════════════════════════════════════
// A5 — اختبارات وحدة رياضيات الضمان (src/lib/payments/escrow.ts)
// دوال خالصة بلا I/O — ميلّي ثانية. هذه هي الرياضيات التي يقف عليها
// كل رقم دج في نظام الضمان: الوديعة، غرامة التأخير، الاسترداد، العمولة.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  LATE_FEE_DAILY_RATE,
  SOVEREIGN_DEPOSIT_RATE,
  RECURRENCE_CYCLE_DAYS,
  MAX_CYCLES,
  computeDepositHeld,
  countDays,
  daysLateFrom,
  computeLateFeePerDay,
  computeAccruedLateFee,
  computeDepositReturn,
  computeRefundPolicy,
  normalizeFeePayer,
  effectiveCommissionRate,
  computeServiceFee,
  renterFeeShareOf,
  vendorCommissionDue,
} from "@/lib/payments/escrow";

describe("escrow — الثوابت المعلنة", () => {
  test("معدلات النظام السيادي: غرامة 30% / وديعة 30% / دورات 7 و30 / سقف 12", () => {
    expect(LATE_FEE_DAILY_RATE).toBe(0.3);
    expect(SOVEREIGN_DEPOSIT_RATE).toBe(0.3);
    expect(RECURRENCE_CYCLE_DAYS.weekly).toBe(7);
    expect(RECURRENCE_CYCLE_DAYS.monthly).toBe(30);
    expect(MAX_CYCLES).toBe(12);
  });
});

describe("escrow — computeDepositHeld (الوديعة المحتجزة)", () => {
  test("الوديعة الصريحة للمنتج تغلب", () => {
    expect(computeDepositHeld(5000, 10_000)).toBe(5000);
  });

  test("بلا وديعة صريحة: 30% من أساس الكراء (ceil)", () => {
    expect(computeDepositHeld(null, 1000)).toBe(300);
    expect(computeDepositHeld(0, 333)).toBe(Math.ceil(333 * 0.3)); // 100
    expect(computeDepositHeld(undefined, 100)).toBe(30);
  });

  test("القيم السالبة تُقصّ — الصريحة تغلب، والساقطة تؤول لقاعدة 30%", () => {
    // وديعة سالبة → لا صريحة → قاعدة 30% من الأساس
    expect(computeDepositHeld(-100, 1000)).toBe(300);
    // الصريحة موجبة تغلب — أساس سالب لا يلغيها (القصّ في الساقطة فقط)
    expect(computeDepositHeld(5000, -500)).toBe(5000);
    // كلاهما سالب → صفر حتمي
    expect(computeDepositHeld(-5, -5)).toBe(0);
  });
});

describe("escrow — أيام (countDays / daysLateFrom)", () => {
  test("countDays: أرضية يوم واحد وceil للكسور", () => {
    const d1 = new Date(Date.UTC(2028, 0, 1));
    const d2 = new Date(Date.UTC(2028, 0, 4));
    expect(countDays(d1, d2)).toBe(3);
    expect(countDays(d1, d1)).toBe(1); // أرضية
    const hours = new Date(d1.getTime() + 12 * 3_600_000);
    expect(countDays(d1, hours)).toBe(1); // ceil(0.5) = 1
  });

  test("daysLateFrom: صفر قبل الانتهاء/داخل اليوم نفسه، أرضية يومية بعده", () => {
    const end = "2028-01-10"; // منتصف ليل UTC
    expect(daysLateFrom(null, new Date())).toBe(0);
    expect(daysLateFrom("not-a-date", new Date())).toBe(0);
    // قبل لحظة الانتهاء أو داخلها: صفر
    expect(daysLateFrom(end, new Date("2028-01-09T23:59:59Z"))).toBe(0);
    expect(daysLateFrom(end, new Date("2028-01-10T00:00:00Z"))).toBe(0);
    // أقل من يوم كامل بعد منتصف ليل الانتهاء: أرضية يومية → صفر
    expect(daysLateFrom("2028-01-10T23:00:00Z", new Date("2028-01-11T10:00:00Z"))).toBe(0);
    expect(daysLateFrom(end, new Date("2028-01-13T00:00:00Z"))).toBe(3);
    expect(daysLateFrom(end, new Date("2028-01-12T12:00:00Z"))).toBe(2); // floor(2.5)
  });
});

describe("escrow — غرامة التأخير (مسقوفة بالوديعة)", () => {
  test("computeLateFeePerDay: 30% round من السعر اليومي", () => {
    expect(computeLateFeePerDay(1000)).toBe(300);
    expect(computeLateFeePerDay(0)).toBe(0);
    expect(computeLateFeePerDay(-50)).toBe(0);
    expect(computeLateFeePerDay(555)).toBe(167); // round(166.5)
  });

  test("computeAccruedLateFee: صفر بلا تأخير، مسقوفة بالوديعة", () => {
    expect(computeAccruedLateFee(0, 300, 5000)).toBe(0);
    expect(computeAccruedLateFee(3, 300, 5000)).toBe(900);
    expect(computeAccruedLateFee(20, 300, 1500)).toBe(1500); // السقف
    expect(computeAccruedLateFee(5, 0, 5000)).toBe(0);
    expect(computeAccruedLateFee(-2, 300, 5000)).toBe(0);
  });

  test("computeDepositReturn: المحتجزة ناقص الغرامة — لا سالب أبداً", () => {
    expect(computeDepositReturn(5000, 900)).toBe(4100);
    expect(computeDepositReturn(1500, 1500)).toBe(0);
    expect(computeDepositReturn(100, 500)).toBe(0); // لا سالب
    expect(computeDepositReturn(1000, -50)).toBe(1000); // غرامة سلبية تُهمل
  });
});

describe("escrow — سياسة الإلغاء", () => {
  test("بلا تاريخ بداية: استرداد كامل 100%", () => {
    const r = computeRefundPolicy(null, 1000);
    expect(r.refundPercent).toBe(100);
    expect(r.refundAmount).toBe(1000);
    expect(r.canCancel).toBe(true);
  });

  test("≥48 ساعة: 100% وقابل للإلغاء", () => {
    const start = new Date(Date.now() + 49 * 3_600_000).toISOString();
    const r = computeRefundPolicy(start, 1000);
    expect(r.refundPercent).toBe(100);
    expect(r.refundAmount).toBe(1000);
    expect(r.canCancel).toBe(true);
  });

  test("24–48 ساعة: 50% مع floor", () => {
    const start = new Date(Date.now() + 30 * 3_600_000).toISOString();
    const r = computeRefundPolicy(start, 1001);
    expect(r.refundPercent).toBe(50);
    expect(r.refundAmount).toBe(500); // floor(1001/2)
    expect(r.canCancel).toBe(true);
  });

  test("<24 ساعة مستقبلية: 0% لكن الإلغاء مسموح", () => {
    const start = new Date(Date.now() + 5 * 3_600_000).toISOString();
    const r = computeRefundPolicy(start, 1000);
    expect(r.refundPercent).toBe(0);
    expect(r.refundAmount).toBe(0);
    expect(r.canCancel).toBe(true);
  });

  test("بداية ماضية: 0% والإلغاء ممنوع", () => {
    const start = new Date(Date.now() - 3_600_000).toISOString();
    const r = computeRefundPolicy(start, 1000);
    expect(r.refundPercent).toBe(0);
    expect(r.refundAmount).toBe(0);
    expect(r.canCancel).toBe(false);
  });
});

describe("escrow — رسوم الخدمة (من يدفع الرسوم)", () => {
  test("normalizeFeePayer: القيمة التاريخية الافتراضية vendor", () => {
    expect(normalizeFeePayer(undefined)).toBe("vendor");
    expect(normalizeFeePayer(null)).toBe("vendor");
    expect(normalizeFeePayer("garbage")).toBe("vendor");
    expect(normalizeFeePayer("renter")).toBe("renter");
    expect(normalizeFeePayer("split")).toBe("split");
  });

  test("effectiveCommissionRate: 10% افتراضياً", () => {
    expect(effectiveCommissionRate(null)).toBe(10);
    expect(effectiveCommissionRate(undefined)).toBe(10);
    expect(effectiveCommissionRate(5)).toBe(5);
  });

  test("computeServiceFee: round(rent × rate / 100)", () => {
    expect(computeServiceFee(1000, null)).toBe(100);
    expect(computeServiceFee(1000, 5)).toBe(50);
    expect(computeServiceFee(999, 10)).toBe(100); // round(99.9)
  });

  test("التوزيع المتسق: vendor → المستأجر 0 والمؤجر كامل", () => {
    expect(renterFeeShareOf("vendor", 100)).toBe(0);
    expect(vendorCommissionDue("vendor", 100)).toBe(100);
  });

  test("التوزيع المتسق: renter → المستأجر كامل والمؤجر 0", () => {
    expect(renterFeeShareOf("renter", 100)).toBe(100);
    expect(vendorCommissionDue("renter", 100)).toBe(0);
  });

  test("التوزيع المتسق: split → نصف + نصف، والمجموع كامل", () => {
    const renter = renterFeeShareOf("split", 101);
    const vendor = vendorCommissionDue("split", 101);
    expect(renter).toBe(51); // round(101/2)
    expect(vendor).toBe(50); // 101 - 51
    expect(renter + vendor).toBe(101); // لا دينار ضائع
  });
});
