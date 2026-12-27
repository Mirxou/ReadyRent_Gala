"use client";

/* ═══════════════════════════════════════════════════════════════
 * شبكة أمان العرض (C5): أي انهيار في عرض كسول التحميل لا يُفرغ
 * الـSPA بالكامل — بديل عربي RTL نظيف مع زر إعادة محاولة يستدعي
 * reset() لإعادة تصيير الشجرة دون إعادة تحميل الصفحة.
 * ═══════════════════════════════════════════════════════════════ */

import { useEffect } from "react";
import { AlertTriangle, RefreshCw, ShieldCheck } from "lucide-react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // سجل الخطأ في الكونسول للتشخيص — لا إخفاء صامت
  useEffect(() => {
    console.error("[error-boundary]", error);
  }, [error]);

  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-6 bg-sovereign-black px-6 text-white"
      dir="rtl"
      role="alert"
    >
      <div className="flex h-16 w-16 items-center justify-center rounded-full border border-red-500/30 bg-red-500/10">
        <AlertTriangle className="h-7 w-7 text-red-400" aria-hidden />
      </div>

      <div className="flex items-center gap-2 text-center">
        <ShieldCheck className="h-4 w-4 text-sovereign-gold" aria-hidden />
        <h1 className="text-lg font-black tracking-tight text-sovereign-gold">
          حدث خطأ غير متوقع
        </h1>
      </div>

      <p className="max-w-md text-center text-xs font-bold leading-relaxed text-white/50">
        تعثّر عرض هذا القسم — بياناتك وأصولك في أمان. أعد المحاولة، وإن استمر
        الخطأ فأعد تحميل الصفحة أو تواصل معنا من الفوتر.
      </p>

      <button
        onClick={reset}
        aria-label="إعادة المحاولة"
        className="flex min-h-12 items-center gap-2 rounded-full border border-sovereign-gold/40 px-8 text-xs font-black text-sovereign-gold transition hover:bg-sovereign-gold/10"
      >
        <RefreshCw className="h-4 w-4" aria-hidden />
        إعادة المحاولة
      </button>

      {error.digest && (
        <p dir="ltr" className="text-[10px] font-mono text-white/25">
          ref: {error.digest}
        </p>
      )}
    </div>
  );
}
