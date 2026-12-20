"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Chrome,
  MessageSquareCode,
  Phone,
  RefreshCw,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";
import type { SessionUser } from "./types";

/* ── استجابات API ── */
interface SendResponse {
  error?: string;
  dev_code?: string;
}

interface VerifyResponse {
  error?: string;
  user?: SessionUser;
}

interface GoogleResponse {
  error?: string;
  authUrl?: string;
}

const inputBase =
  "h-12 rounded-xl border-white/10 bg-white/[0.03] text-sm text-white outline-none placeholder:text-white/25 transition focus-visible:border-sovereign-gold/50 focus-visible:ring-sovereign-gold/30";

/**
 * دخول الهاتف الجزائري — منقول من المانح القديم (تبويب الهاتف في صفحة
 * الدخول + مساري api/auth/phone/send و api/auth/phone/verify).
 * خطوتان: إرسال الرمز ثم التحقق. عند نجاح التحقق تُستدعى onAuthed
 * بمستخدم بنفس شكل استجابة مسار الدخول (SessionUser).
 * في وضع التطوير يعيد الخادم dev_code فيُعرض تلميح "وضع التطوير".
 */
export function PhoneAuthForm({ onAuthed }: { onAuthed: (user: SessionUser) => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [phone, setPhone] = useState("");
  const [sentPhone, setSentPhone] = useState("");
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);

  const sendCode = async () => {
    setError(null);
    if (!phone.trim()) {
      setError("أدخل رقم الهاتف أولاً");
      return;
    }
    setSending(true);
    try {
      const res = await fetch("/api/auth/phone/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = (await res.json().catch(() => null)) as SendResponse | null;
      if (!res.ok) {
        setError(data?.error ?? "تعذّر إرسال الرمز — حاول مجدداً");
        return;
      }
      setDevCode(
        typeof data?.dev_code === "string" && data.dev_code ? data.dev_code : null
      );
      setSentPhone(phone.trim());
      setCode("");
      setStep(2);
    } catch {
      setError("خطأ في الاتصال بالخادم");
    } finally {
      setSending(false);
    }
  };

  const verifyCode = async () => {
    setError(null);
    if (!/^\d{6}$/.test(code.trim())) {
      setError("أدخل رمز التحقق المكوّن من 6 أرقام");
      return;
    }
    setVerifying(true);
    try {
      const res = await fetch("/api/auth/phone/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: sentPhone || phone, code: code.trim() }),
      });
      const data = (await res.json().catch(() => null)) as VerifyResponse | null;
      if (!res.ok || !data?.user) {
        setError(data?.error ?? "رمز التحقق غير صحيح أو منتهي الصلاحية");
        return;
      }
      onAuthed(data.user);
    } catch {
      setError("خطأ في الاتصال بالخادم");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="w-full space-y-5">
      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {step === 1 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendCode();
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="auth-phone" className="text-xs font-bold text-white/60">
              رقم الهاتف
            </Label>
            <div className="relative">
              <Phone className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
              <Input
                id="auth-phone"
                dir="ltr"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0555123456"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={sending}
                className={cn(inputBase, "pe-10 text-left")}
              />
            </div>
            <p className="text-[10px] font-bold text-white/30">
              يقبل الصيغة المحلية 05… أو الدولية ‎+213…
            </p>
          </div>
          <SovereignButton
            type="submit"
            variant="primary"
            size="md"
            className="w-full"
            isLoading={sending}
            withShimmer
          >
            أرسل الرمز
          </SovereignButton>
        </form>
      )}

      {step === 2 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            verifyCode();
          }}
          className="space-y-4"
        >
          <p className="text-[11px] font-bold text-white/50">
            أدخل الرمز المُرسل إلى{" "}
            <span dir="ltr" className="text-sovereign-gold">
              {sentPhone || phone}
            </span>
          </p>

          {devCode && (
            <div className="flex items-center gap-2 rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10 px-4 py-3">
              <MessageSquareCode className="h-4 w-4 shrink-0 text-sovereign-gold" />
              <p className="text-[11px] font-bold text-sovereign-gold">
                وضع التطوير — الرمز:{" "}
                <span dir="ltr" className="font-black tracking-[0.3em]">
                  {devCode}
                </span>
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="auth-otp" className="text-xs font-bold text-white/60">
              رمز التحقق
            </Label>
            <Input
              id="auth-otp"
              dir="ltr"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="••••••"
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              disabled={verifying}
              className={cn(inputBase, "text-center tracking-[0.5em]")}
            />
          </div>

          <SovereignButton
            type="submit"
            variant="primary"
            size="md"
            className="w-full"
            isLoading={verifying}
            withShimmer
          >
            تحقّق
          </SovereignButton>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setStep(1);
                setDevCode(null);
                setError(null);
              }}
              className="flex items-center gap-1 text-[11px] font-bold text-white/40 transition hover:text-sovereign-gold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              تغيير الرقم
            </button>
            <button
              type="button"
              onClick={sendCode}
              disabled={sending}
              className="flex items-center gap-1 text-[11px] font-bold text-white/40 transition hover:text-sovereign-gold disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", sending && "animate-spin")} />
              إعادة إرسال الرمز
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * زر الدخول عبر Google — يستدعي GET /api/auth/google:
 *   - غير مُعد (503 + خطأ عربي) → onError(رسالة تُعرض مضمّنة عند المستدعي).
 *   - مُعدّ → استجابة { authUrl } (أو تحويل HTTP) فيفتحه المتصفح مباشرة
 *     في صفحة موافقة Google عبر window.location.href.
 */
export function GoogleAuthButton({ onError }: { onError: (message: string) => void }) {
  const [loading, setLoading] = useState(false);

  const start = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/google", {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as GoogleResponse | null;
        onError(data?.error ?? "تعذّر بدء الدخول عبر Google — حاول مجدداً");
        return;
      }
      const data = (await res.json().catch(() => null)) as GoogleResponse | null;
      const target =
        typeof data?.authUrl === "string" && data.authUrl
          ? data.authUrl
          : res.redirected
            ? res.url
            : null;
      if (target) {
        window.location.href = target;
        return;
      }
      onError("تعذّر بدء الدخول عبر Google — حاول مجدداً");
    } catch {
      onError("خطأ في الاتصال بالخادم");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SovereignButton
      type="button"
      variant="secondary"
      size="md"
      className="w-full"
      isLoading={loading}
      onClick={start}
    >
      <Chrome className="h-4 w-4" />
      الدخول عبر Google
    </SovereignButton>
  );
}
