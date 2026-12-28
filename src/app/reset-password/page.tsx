import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { ResetPasswordForm } from "./reset-password-form";

// ═══════════════════════════════════════════════════════════════
// G1 — صفحة إعادة تعيين كلمة المرور (وجهة رابط بريد PASSWORD_RESET)
// خادمية بميتاداتا ثابتة + نموذج عميل داخل Suspense (useSearchParams
// لا يعمل أثناء الترميم الخادمي بدونها). الرمز لا يُطبع في الـHTML
// الخادمي — يُقرأ على العميل فقط. الصفحة حساسة (رمز خاص) → noindex.
// ═══════════════════════════════════════════════════════════════
export const metadata: Metadata = {
  title: "إعادة تعيين كلمة المرور | STANDARD",
  description:
    "أعد تعيين كلمة مرور حسابك في STANDARD عبر رمز الاستعادة المرسل إلى بريدك — صالح لساعة واحدة.",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-sovereign-black px-4 py-10 text-white">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10">
          <span className="text-sm font-black text-sovereign-gold">S</span>
        </div>
        <div className="text-right leading-tight">
          <div className="text-sm font-black tracking-tight text-sovereign-gold">
            STANDARD
          </div>
          <div className="text-[9px] font-bold uppercase tracking-[0.25em] text-white/35">
            هنا الأصول بضمان رقمي
          </div>
        </div>
      </div>
      <Suspense
        fallback={
          <div className="flex w-full max-w-md flex-col items-center gap-3 rounded-[32px] border border-white/10 bg-sovereign-obsidian/95 p-12">
            <Loader2 className="h-8 w-8 animate-spin text-sovereign-gold" />
            <p className="text-[11px] font-bold text-white/40">جارٍ التحميل…</p>
          </div>
        }
      >
        <ResetPasswordForm />
      </Suspense>
    </main>
  );
}
