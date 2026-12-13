"use client";

import { useEffect } from "react";

// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — قفل تمرير الخلفية عند فتح حوارات inset-0 الثابتة
// (contracts / bookings / wallet / signature-pad). عدّاد مرجعي
// يسمح بتداخل حوارات (توقيع فوق عقد) دون تحرير مبكر للقفل.
// ═══════════════════════════════════════════════════════════════

let lockCount = 0;

export function useBodyScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;

    lockCount += 1;
    if (lockCount === 1) {
      // تعويض فراغ شريط التمرير كي لا يقفز التخطيط عند الإقفال
      const scrollbarGap =
        window.innerWidth - document.documentElement.clientWidth;
      document.body.style.overflow = "hidden";
      if (scrollbarGap > 0) {
        document.body.style.paddingRight = `${scrollbarGap}px`;
      }
    }

    return () => {
      lockCount -= 1;
      if (lockCount === 0) {
        document.body.style.overflow = "";
        document.body.style.paddingRight = "";
      }
    };
  }, [active]);
}
