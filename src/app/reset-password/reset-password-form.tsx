"use client";

// ═══════════════════════════════════════════════════════════════
// G1 — نموذج إعادة تعيين كلمة المرور (الواجهة)
// الرابط من بريد PASSWORD_RESET: /reset-password?token=<raw>
// لا يقرأ الرمز إلا على العميل بعد التحميل (useSearchParams داخل
// Suspense) — صفر قراءة رابط أثناء الرسم الخادمي فلا hydration
// mismatch ولا رمز في الـHTML الخادمي الأولي.
// ═══════════════════════════════════════════════════════════════
import React, { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { apiSend } from "@/lib/api-client";

/** سياسة كلمة المرور — مطابقة حرفياً لسياسة الخادم (reset-password route):
 *  8 أحرف فأكثر + حرف + رقم. المؤشر الحي يريح المستخدم قبل الإرسال. */
function passwordPolicyError(pw: string): string | null {
  if (pw.length < 8) return "كلمة المرور يجب أن تكون 8 أحرف على الأقل";
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) {
    return "كلمة المرور يجب أن تحتوي على حرف ورقم على الأقل";
  }
  return null;
}

export function ResetPasswordForm() {
  const params = useSearchParams();
  const token = useMemo(() => (params.get("token") ?? "").trim(), [params]);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // تنعيم أي تغيير — يُمسح الخطأ في معالج الحدث نفسه (لا داخل تأثير:
  // setState المتزامن داخل useEffect يفتح تعقيم/تكرار رسم في قواعد
  // react-hooks الجديدة، ومسح الخطأ عند الكتابة هو السلوك المقصود أساساً)
  const editNewPassword = (v: string) => {
    setNewPassword(v);
    if (error) setError(null);
  };
  const editConfirmPassword = (v: string) => {
    setConfirmPassword(v);
    if (error) setError(null);
  };

  const clientError = passwordPolicyError(newPassword);
  const matchError =
    confirmPassword && newPassword !== confirmPassword
      ? "كلمتا المرور غير متطابقتين"
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || done) return;

    // تحقق العميل أولاً — نفس سياسة الخادم (رسالة عربية فورية)
    const policy = passwordPolicyError(newPassword);
    if (policy) {
      setError(policy);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("كلمتا المرور غير متطابقتين");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const r = await apiSend<{ message?: string }>(
        "/api/auth/reset-password",
        "POST",
        { token, newPassword }
      );
      if (r.ok) {
        setDone(true);
      } else {
        // الخطأ الحقيقي من الخادم يظهر بلا انهيار (رمز منتهٍ/غير صالح…)
        setError(r.error);
      }
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقق من اتصالك وحاول مجدداً");
    } finally {
      setSubmitting(false);
    }
  }

  // ── رابط بلا رمز: بطاقة نظيفة + عودة للدخول من الرئيسية ──
  if (!token) {
    return (
      <div className="w-full max-w-md rounded-[32px] border border-sovereign-gold/20 bg-sovereign-obsidian/95 p-8 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10">
          <AlertCircle className="h-6 w-6 text-amber-400" />
        </div>
        <h1 className="mt-5 text-lg font-black tracking-tight text-sovereign-gold">
          رابط إعادة التعيين غير مكتمل
        </h1>
        <p className="mt-3 text-xs leading-relaxed text-white/50">
          هذا الرابط لا يحتوي على رمز إعادة التعيين. افتح رسالة «إعادة تعيين
          كلمة المرور» من بريدك واضغط الرابط الكامل، أو اطلب رابطاً جديداً من
          صفحة تسجيل الدخول.
        </p>
        <Link href="/" className="mt-6 block">
          <SovereignButton variant="primary" className="w-full">
            <ShieldCheck className="h-4 w-4" />
            العودة وتسجيل الدخول
          </SovereignButton>
        </Link>
      </div>
    );
  }

  // ── النجاح: تأكيد واضح + رجوع للرئيسية (الدخول من حوار المصادقة) ──
  if (done) {
    return (
      <div className="w-full max-w-md rounded-[32px] border border-sovereign-gold/20 bg-sovereign-obsidian/95 p-8 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10">
          <CheckCircle2 className="h-6 w-6 text-emerald-400" />
        </div>
        <h1 className="mt-5 text-lg font-black tracking-tight text-sovereign-gold">
          تم إعادة تعيين كلمة المرور بنجاح
        </h1>
        <p className="mt-3 text-xs leading-relaxed text-white/50">
          كلمة المرور الجديدة أصبحت سارية، وقد أُنهيت كل جلساتك القديمة لأمان
          حسابك. عُد إلى الرئيسية وسجّل الدخول بمعطياتك الجديدة.
        </p>
        <Link href="/" className="mt-6 block">
          <SovereignButton variant="primary" className="w-full">
            <ShieldCheck className="h-4 w-4" />
            العودة إلى الرئيسية
          </SovereignButton>
        </Link>
      </div>
    );
  }

  const pwInputType = showPw ? "text" : "password";

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="w-full max-w-md rounded-[32px] border border-sovereign-gold/20 bg-sovereign-obsidian/95 p-8 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
        <KeyRound className="h-6 w-6 text-sovereign-gold" />
      </div>
      <h1 className="mt-5 text-lg font-black tracking-tight text-sovereign-gold">
        كلمة مرور جديدة
      </h1>
      <p className="mt-2 text-xs leading-relaxed text-white/50">
        اختر كلمة مرور قوية لحسابك — 8 أحرف على الأقل وتحتوي على حرف ورقم.
        الرمز من بريدك صالح لمدة ساعة واحدة وللاستخدام مرة واحدة.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold leading-relaxed text-red-300">{error}</p>
        </div>
      )}

      <label className="mt-6 block">
        <span className="mb-2 block text-[11px] font-black text-white/60">
          كلمة المرور الجديدة
        </span>
        <div className="relative">
          <input
            type={pwInputType}
            value={newPassword}
            onChange={(e) => editNewPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            dir="ltr"
            className="w-full rounded-2xl border border-white/10 bg-sovereign-black/70 px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-sovereign-gold/50"
            placeholder="••••••••"
          />
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
            className="absolute inset-y-0 left-3 flex items-center text-white/40 transition hover:text-white/80"
          >
            {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>

      <label className="mt-4 block">
        <span className="mb-2 block text-[11px] font-black text-white/60">
          تأكيد كلمة المرور
        </span>
        <input
          type={pwInputType}
          value={confirmPassword}
          onChange={(e) => editConfirmPassword(e.target.value)}
          required
          minLength={8}
          autoComplete="new-password"
          dir="ltr"
          className="w-full rounded-2xl border border-white/10 bg-sovereign-black/70 px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-sovereign-gold/50"
          placeholder="••••••••"
        />
      </label>

      {/* مؤشر السياسة الحي — صادق: يخالف الخادم يظهر فوراً */}
      {newPassword && (clientError || matchError) && (
        <p className="mt-3 text-[11px] font-bold text-amber-300/90">
          {matchError ?? clientError}
        </p>
      )}

      <SovereignButton
        variant="primary"
        type="submit"
        className="mt-6 w-full"
        disabled={
          submitting || !newPassword || !confirmPassword || !!clientError || !!matchError
        }
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            جارٍ إعادة التعيين…
          </>
        ) : (
          "إعادة تعيين كلمة المرور"
        )}
      </SovereignButton>

      <p className="mt-5 text-center text-[11px] font-bold text-white/35">
        <Link href="/" className="transition hover:text-sovereign-gold">
          العودة إلى الرئيسية
        </Link>
      </p>
    </form>
  );
}
