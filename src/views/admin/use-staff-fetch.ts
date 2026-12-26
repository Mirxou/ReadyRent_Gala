// ═══════════════════════════════════════════════════════════════
// خُطّاف الجلب الإداري المشترك — حشو الأثر الواحد بمكان واحد:
// البوابة الدورية + علَم الحياة (alive) + تأجيل الركضة الأولى
// (حافة set-state-in-effect) — والأقسام تدفع جلبها ومفاتيحها فقط.
// تعليق eslint واحد هنا بدل واحد في كل قسم.
// ═══════════════════════════════════════════════════════════════

"use client";

import { useEffect } from "react";
import { isStaff } from "@/lib/roles";

/** يدير جلب نطاق إداري: يعمل فقط لطاقم مُصادَق، ويُنهي النتائج
 *  المتأخرة عبر alive عند تفكيك المكوّن. المفاتيح = [role, ...deps]. */
export function useStaffFetch(
  role: string | undefined,
  run: (alive: () => boolean) => Promise<void>,
  deps: readonly unknown[]
): void {
  useEffect(() => {
    if (!role || !isStaff(role)) return;
    let alive = true;
    void (async () => {
      await Promise.resolve();
      if (!alive) return;
      await run(() => alive);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, ...deps]);
}
