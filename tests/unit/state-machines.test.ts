// ═══════════════════════════════════════════════════════════════
// A2 — اختبارات وحدة آلة حالات الحجز (خالصة، بالمللي ثانية، بلا DB)
// العقد الذي تثبته:
//   1) لكل حالة مسحية (sweep-tracked) مخرج قانوني — لا انحصار.
//   2) overdue لا تحبس الودائع: مؤهلة للتحرير ولها مخرج completed.
//   3) الحالات النهائية نهائية فعلاً، والانتقالات الخاطئة مرفوضة.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  BOOKING_STATUSES,
  VALID_TRANSITIONS,
  canTransition,
  canRelease,
  canCancel,
  RELEASE_ELIGIBLE_STATUSES,
  CANCEL_ELIGIBLE_STATUSES,
  SWEEP_TRACKED_STATUSES,
  SWEEP_CLAIM_STATUSES,
  ACTIVE_DISPUTE_STATUSES,
} from "@/lib/bookings/state-machines";

describe("state-machines — البنية", () => {
  test("BOOKING_STATUSES تتضمن overdue وتغطي جدول الانتقالات كاملاً", () => {
    expect(BOOKING_STATUSES).toContain("overdue");
    for (const s of BOOKING_STATUSES) {
      expect(VALID_TRANSITIONS[s]).toBeDefined();
    }
  });

  test("overdue: [completed] — الخروج القانوني الوحيد (قتل القفل الميت)", () => {
    expect([...VALID_TRANSITIONS.overdue]).toEqual(["completed"]);
  });

  test("انتقالات المسح مصرَّح بها: confirmed/active → overdue", () => {
    expect(canTransition("confirmed", "overdue")).toBe(true);
    expect(canTransition("active", "overdue")).toBe(true);
    // والمسار الطبيعي يبقى سليماً
    expect(canTransition("pending", "confirmed")).toBe(true);
    expect(canTransition("confirmed", "active")).toBe(true);
    expect(canTransition("active", "completed")).toBe(true);
  });
});

describe("state-machines — لا انحصار (كل حالة مسحية لها مخرج)", () => {
  test("كل SWEEP_TRACKED_STATUSES لها انتقال قانوني واحد على الأقل", () => {
    for (const s of SWEEP_TRACKED_STATUSES) {
      const exits = VALID_TRANSITIONS[s];
      expect(Array.isArray(exits)).toBe(true);
      expect(exits.length).toBeGreaterThan(0);
    }
  });

  test("overdue لا تحبس الودائع: مؤهلة للتحرير + مخرجها قانوني", () => {
    // الوديعة المحتجزة على حجز متأخر تصبح قابلة للوصول (مع الغرامة)
    expect(canRelease("overdue", "held")).toBe(true);
    // والمخرج موجود في الجدول (completed عبر تحرير الضمان)
    expect(canTransition("overdue", "completed")).toBe(true);
  });

  test("كل الحالات المؤهلة للتحرير لها مخرج قانوني (لا سكة صمّاء)", () => {
    for (const s of RELEASE_ELIGIBLE_STATUSES) {
      expect(VALID_TRANSITIONS[s].length).toBeGreaterThan(0);
    }
  });
});

describe("state-machines — الحراس الخالصون", () => {
  test("canTransition يرفض الانتقالات غير القانونية والحالات المجهولة", () => {
    expect(canTransition("pending", "completed")).toBe(false);
    expect(canTransition("pending", "active")).toBe(false);
    expect(canTransition("confirmed", "completed")).toBe(false);
    expect(canTransition("active", "pending")).toBe(false);
    expect(canTransition("overdue", "cancelled")).toBe(false);
    expect(canTransition("nonexistent", "completed")).toBe(false);
    expect(canTransition("pending", "nonexistent")).toBe(false);
  });

  test("الحالات النهائية (completed/cancelled) بلا مخرج", () => {
    expect(VALID_TRANSITIONS.completed.length).toBe(0);
    expect(VALID_TRANSITIONS.cancelled.length).toBe(0);
  });

  test("canRelease يتطلب ضماناً محتجزاً + حالة مؤهلة", () => {
    expect(canRelease("confirmed", "held")).toBe(true);
    expect(canRelease("active", "held")).toBe(true);
    expect(canRelease("overdue", "held")).toBe(true);
    // سالب: حالة غير مؤهلة أو ضمان غير محتجز
    expect(canRelease("pending", "held")).toBe(false);
    expect(canRelease("completed", "held")).toBe(false);
    expect(canRelease("cancelled", "held")).toBe(false);
    expect(canRelease("active", "none")).toBe(false);
    expect(canRelease("overdue", "released")).toBe(false);
    expect(canRelease("confirmed", "refunded")).toBe(false);
  });

  test("canCancel مطابق للسياسة: pending/confirmed/active فقط", () => {
    for (const s of CANCEL_ELIGIBLE_STATUSES) {
      expect(canCancel(s)).toBe(true);
    }
    expect(canCancel("overdue")).toBe(false);
    expect(canCancel("completed")).toBe(false);
    expect(canCancel("cancelled")).toBe(false);
    expect(canCancel("anything")).toBe(false);
  });

  test("SWEEP_CLAIM ⊂ SWEEP_TRACKED (المسح يوسم ما يتتبعه ولا العكس)", () => {
    for (const s of SWEEP_CLAIM_STATUSES) {
      expect((SWEEP_TRACKED_STATUSES as readonly string[]).includes(s)).toBe(true);
    }
    expect(SWEEP_CLAIM_STATUSES).not.toContain("overdue");
  });
});

describe("state-machines — النزاع النشط (البند 7)", () => {
  test("ACTIVE_DISPUTE_STATUSES: النشطة فقط — المحسومة مستثناة", () => {
    expect([...ACTIVE_DISPUTE_STATUSES]).toEqual([
      "filed",
      "under_review",
      "mediation",
      "appealed",
    ]);
    expect(ACTIVE_DISPUTE_STATUSES).not.toContain("resolved");
    expect(ACTIVE_DISPUTE_STATUSES).not.toContain("closed");
  });
});
