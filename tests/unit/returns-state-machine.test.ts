// ═══════════════════════════════════════════════════════════════
// J1 — اختبارات وحدة آلة حالات المرتجعات (خالصة، بالمللي ثانية، بلا DB)
// العقد الذي تثبته:
//   1) جدول الانتقالات: pending → approved|rejected فقط، وapproved →
//      completed فقط — لا قفزات ولا خروج من النهائيات.
//   2) الحالات النشطة/النهائية تقسمان RETURN_STATUSES تقسيماً كاملاً
//      بلا تداخل (شرط بوابة «طلب نشط واحد لكل حجز» الصحيح).
//   3) التسميات العربية تغطي كل الحالات بلا مفاتيح ناقصة.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import {
  RETURN_STATUSES,
  ACTIVE_RETURN_STATUSES,
  TERMINAL_RETURN_STATUSES,
  RETURN_TRANSITIONS,
  RETURN_STATUS_LABELS_AR,
  canTransitionReturn,
} from "@/lib/returns/state-machine";

describe("RETURN_TRANSITIONS — بنية دورة الحياة", () => {
  test("كل حالة معرّفة في جدول الانتقالات — لا حالة يتيمة", () => {
    for (const s of RETURN_STATUSES) {
      expect(RETURN_TRANSITIONS[s]).toBeDefined();
    }
  });

  test("pending → approved|rejected فقط — لا قفز للإكمال", () => {
    expect([...RETURN_TRANSITIONS.pending]).toEqual(["approved", "rejected"]);
  });

  test("approved → completed فقط — إنهاء بعد القبول لا قبله", () => {
    expect([...RETURN_TRANSITIONS.approved]).toEqual(["completed"]);
  });

  test("النهائيات نهائية فعلاً — rejected/completed بلا مخرج", () => {
    expect([...RETURN_TRANSITIONS.rejected]).toEqual([]);
    expect([...RETURN_TRANSITIONS.completed]).toEqual([]);
  });
});

describe("canTransitionReturn — الحارس الخالص", () => {
  test("الانتقالات القانونية مقبولة", () => {
    expect(canTransitionReturn("pending", "approved")).toBe(true);
    expect(canTransitionReturn("pending", "rejected")).toBe(true);
    expect(canTransitionReturn("approved", "completed")).toBe(true);
  });

  test("القفزات الممنوعة مرفوضة", () => {
    expect(canTransitionReturn("pending", "completed")).toBe(false);
    expect(canTransitionReturn("pending", "pending")).toBe(false);
    expect(canTransitionReturn("approved", "rejected")).toBe(false);
    expect(canTransitionReturn("approved", "approved")).toBe(false);
    expect(canTransitionReturn("completed", "pending")).toBe(false);
  });

  test("النهائيات لا تخرج منها بأي شكل", () => {
    for (const to of RETURN_STATUSES) {
      expect(canTransitionReturn("rejected", to)).toBe(false);
      expect(canTransitionReturn("completed", to)).toBe(false);
    }
  });

  test("حالات مجهولة مرفوضة دائماً", () => {
    expect(canTransitionReturn("frozen", "approved")).toBe(false);
    expect(canTransitionReturn("pending", "frozen")).toBe(false);
    expect(canTransitionReturn("", "approved")).toBe(false);
  });
});

describe("ACTIVE/TERMINAL — تقسيم كامل بلا تداخل (شرط بوابة الطلب النشط)", () => {
  test("الاتحاد يغطي كل الحالات والتقاطع فارغ", () => {
    const all = new Set<string>(RETURN_STATUSES);
    for (const s of [...ACTIVE_RETURN_STATUSES, ...TERMINAL_RETURN_STATUSES]) {
      expect(all.has(s)).toBe(true);
    }
    expect(
      ACTIVE_RETURN_STATUSES.length + TERMINAL_RETURN_STATUSES.length
    ).toBe(RETURN_STATUSES.length);
    for (const a of ACTIVE_RETURN_STATUSES) {
      expect(
        (TERMINAL_RETURN_STATUSES as readonly string[]).includes(a)
      ).toBe(false);
    }
  });

  test("النشطة تحديداً هي القفل القديم المتوافق مع POST /api/returns", () => {
    // POST /api/returns التاريخي يمنع الإنشاء أثناء pending|approved —
    // تغيير هذه القائمة يكسر العقد القديم فلا تسمح بأي انحراف صامت.
    expect([...ACTIVE_RETURN_STATUSES]).toEqual(["pending", "approved"]);
  });
});

describe("RETURN_STATUS_LABELS_AR — تسميات العرض", () => {
  test("كل الحالات لها تسمية غير فارغة", () => {
    for (const s of RETURN_STATUSES) {
      expect(RETURN_STATUS_LABELS_AR[s].length).toBeGreaterThan(0);
    }
  });

  test("نفس التسميات القديمة حرفياً (توافق الواجهة القائمة)", () => {
    expect(RETURN_STATUS_LABELS_AR.pending).toBe("قيد المراجعة");
    expect(RETURN_STATUS_LABELS_AR.approved).toBe("مقبول");
    expect(RETURN_STATUS_LABELS_AR.rejected).toBe("مرفوض");
    expect(RETURN_STATUS_LABELS_AR.completed).toBe("مكتمل");
  });
});
