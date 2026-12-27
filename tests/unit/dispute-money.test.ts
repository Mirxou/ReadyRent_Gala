// ═══════════════════════════════════════════════════════════════
// E3 — اختبارات ربط الفصل في النزاعات بالمال (src/lib/disputes-money.ts)
// خالصة، بالمللي ثانية، بلا DB. العقود التي تثبتها:
//   • approved + ضمان محتجز → استرداد إداري كامل (refund_full).
//   • rejected + ضمان محتجز + حالة مؤهلة → تحرير طبيعي (release).
//   • rejected + حالة غير مؤهلة (pending/completed) → skip بلا حركة.
//   • لا ضمان محتجز (released/refunded/none) أو حجز غائب → skip.
//   • سباق قرارين متضادين مستحيل على مستوى القرار: النتيجة دالة نقية
//     للحالة المرّة فقط.
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import { decideDisputeMoney } from "@/lib/disputes-money";

describe("decideDisputeMoney — خريطة القرار→المال", () => {
  test("approved + ضمان محتجز → استرداد إداري كامل", () => {
    const out = decideDisputeMoney(
      "approved",
      { escrowStatus: "held", status: "active" },
      "جهاز تالف"
    );
    expect(out.action).toBe("refund_full");
    expect(out.reasonLabel).toContain("مقبول");
    expect(out.reasonLabel).toContain("جهاز تالف");
  });

  test("rejected + ضمان محتجز + حالة مؤهلة → تحرير طبيعي", () => {
    for (const status of ["confirmed", "active", "overdue"]) {
      const out = decideDisputeMoney(
        "rejected",
        { escrowStatus: "held", status },
        null
      );
      expect(out.action).toBe("release");
      expect(out.reasonLabel).toContain("مرفوض");
    }
  });

  test("rejected + حالة غير مؤهلة → skip بلا حركة مال", () => {
    for (const status of ["pending", "completed", "cancelled"]) {
      const out = decideDisputeMoney("rejected", {
        escrowStatus: "held",
        status,
      });
      expect(out.action).toBe("skip");
    }
  });

  test("لا ضمان محتجز → skip مهما كان القرار", () => {
    for (const escrowStatus of ["released", "refunded", "none"]) {
      expect(decideDisputeMoney("approved", { escrowStatus, status: "active" }).action).toBe("skip");
      expect(decideDisputeMoney("rejected", { escrowStatus, status: "active" }).action).toBe("skip");
    }
  });

  test("حجز غائب → skip (نزاع بلا حجز)", () => {
    expect(decideDisputeMoney("approved", null).action).toBe("skip");
    expect(decideDisputeMoney("rejected", undefined).action).toBe("skip");
  });

  test("سبب skip يذكر غياب الضمان أو الحالة المسدودة", () => {
    const noEscrow = decideDisputeMoney("approved", {
      escrowStatus: "released",
      status: "completed",
    });
    expect(noEscrow.reasonLabel).toContain("لا يوجد ضمان محتجز");

    const blocked = decideDisputeMoney("rejected", {
      escrowStatus: "held",
      status: "pending",
    });
    expect(blocked.reasonLabel).toContain("لا تسمح بالتحرير");
  });

  test("العنوان يظهر في سبب الحركات المنفَّذة فقط", () => {
    const refund = decideDisputeMoney(
      "approved",
      { escrowStatus: "held", status: "active" },
      "عنصر ناقص"
    );
    expect(refund.reasonLabel).toContain("عنصر ناقص");

    const skip = decideDisputeMoney("approved", {
      escrowStatus: "released",
      status: "completed",
    });
    expect(skip.reasonLabel).not.toContain("عنصر ناقص");
  });
});
