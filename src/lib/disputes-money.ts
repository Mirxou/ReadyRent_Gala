// ═══════════════════════════════════════════════════════════════
// STANDARD — ربط الفصل في النزاعات بالمال (Phase E/E3)
// دوال خالصة بلا I/O — تعريف القرار المالي الوحيد لكل حكم نزاع.
//
// البند 7 من العقد يَعِد: «في حالة نزاع يُحتجز المبلغ حتى يتم الفصل»
// — قبل هذا الملف كان الفصل يحرّك الحالة والإشعارات فقط والمبلغ
// يظل محتجزاً إلى ما لا نهاية (وعد بلا تنفيذ). الآن:
//   • approved (المستأجر كسب) → استرداد إداري كامل للضمان إلى محفظته
//   • rejected (المؤجر كسب)  → تحرير الضمان الطبيعي (عمولة + دفعة بائع)
//   • لا ضمان محتجز أو حالة غير مؤهلة → قرار مسجّل بلا حركة مال
// ═══════════════════════════════════════════════════════════════
import { canRelease } from "@/lib/bookings/state-machines";
import { BOOKING_STATUS_LABELS_AR } from "@/lib/status-labels";

export type DisputeResolution = "approved" | "rejected";

export type DisputeMoneyAction =
  | { action: "refund_full"; reasonLabel: string }
  | { action: "release"; reasonLabel: string }
  | { action: "skip"; reasonLabel: string };

/**
 * القرار المالي الوحيد لحكم نزاع — يستورده مسار الفصل ويُختبر وحدوياً.
 * booking هو الشكل المقلَّص الذي يحمله include الحجز في المسار.
 */
export function decideDisputeMoney(
  resolution: DisputeResolution,
  booking: { escrowStatus: string; status: string } | null | undefined,
  disputeTitle?: string | null
): DisputeMoneyAction {
  const titlePart = disputeTitle ? ` «${disputeTitle}»` : "";

  if (!booking || booking.escrowStatus !== "held") {
    return {
      action: "skip",
      reasonLabel: "لا يوجد ضمان محتجز على هذا الحجز — سُجّل القرار بلا حركة مال",
    };
  }

  if (resolution === "approved") {
    return {
      action: "refund_full",
      reasonLabel: `نزاع مقبول${titlePart} — استرداد كامل الضمان إلى محفظة المستأجر`,
    };
  }

  // rejected: المؤجر كسب — التحرير الطبيعي يتطلب حالة مؤهلة (state-machines)
  if (canRelease(booking.status, booking.escrowStatus)) {
    return {
      action: "release",
      reasonLabel: `نزاع مرفوض${titlePart} — تحرير الضمان للمؤجر وفق مادة 17`,
    };
  }

  return {
    action: "skip",
    reasonLabel: `حالة الحجز «${BOOKING_STATUS_LABELS_AR[booking.status] ?? booking.status}» لا تسمح بالتحرير — سُجّل القرار بلا حركة مال`,
  };
}
