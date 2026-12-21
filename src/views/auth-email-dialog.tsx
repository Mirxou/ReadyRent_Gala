"use client";

// ═══ STANDARD — حوار المصادقة الموحّد (بريد/هاتف/Google) ═══
// مستخرج من page.tsx (درس auth_ui_two_homes: مصادقة الهاتف وGoogle
// كانت في views/ بينما بريد/إنشاء/استعادة مضمّنة في page.tsx —
// الآن المنزل الواحد: كل أوضاع المصادقة في هذا المكوّن الوحيد).
import { useState } from "react";
import dynamic from "next/dynamic";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import type { SessionUser } from "./types";

const PhoneAuthForm = dynamic(
  () => import("./auth-phone-form").then((m) => m.PhoneAuthForm),
  { ssr: false, loading: () => <div className="py-8 text-center text-white/40">جارٍ التحميل...</div> }
);
const GoogleAuthButton = dynamic(
  () => import("./auth-phone-form").then((m) => m.GoogleAuthButton),
  { ssr: false, loading: () => null }
);


/** حسابات العرض التجريبي — تعبئة سريعة بضغطة (نفس بيانات التغذية).
 *  الإنتاج: الفرع يُقصّ ساكناً من حزمة العميل (NODE_ENV ثابت وقت البناء) —
 *  سطح الدخول لا يعرض أي اعتماد مهما كانت تغذية القاعدة. */
const DEMO_ACCOUNTS =
  process.env.NODE_ENV !== "production"
    ? [
        { email: "user@standard.dz", password: "password123", label: "زبون — حساب تجريبي" },
        { email: "vendor@standard.dz", password: "vendor123", label: "بائع/كاشير — متجر دار القصر" },
        { email: "admin@standard.dz", password: "admin123", label: "مدير النظام" },
      ]
    : [];

interface AuthEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** نجاح أي مسار مصادقة: الجلسة + التبويب الافتتاحي + تحديث البيانات — قرار الوالد الواحد */
  onAuthenticated: (user: SessionUser) => void;
}

export function AuthEmailDialog({ open, onOpenChange, onAuthenticated }: AuthEmailDialogProps) {
  const [authMode, setAuthMode] = useState<"login" | "register" | "forgot" | "phone">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Register mode state
  const [regFirstName, setRegFirstName] = useState("");
  const [regLastName, setRegLastName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");

  // Forgot-password flow state — خطوتان داخل المتصفح
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotToken, setForgotToken] = useState<string | null>(null);
  const [forgotNewPassword, setForgotNewPassword] = useState("");
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState("");

  // React onSubmit — النمط الحاسم (بلا سكربتات مضمنة ولا تنقّل)
  const handleLoginSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر تسجيل الدخول — حاول مجدداً");
        return;
      }
      setPassword("");
      onAuthenticated(data?.user ?? null);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  // إنشاء حساب — نفس مسار نجاح الدخول حرفياً
  const handleRegisterSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (regPassword !== regConfirmPassword) {
      setError("كلمة المرور وتأكيدها غير متطابقتين");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: regFirstName,
          lastName: regLastName,
          email: regEmail,
          username: regUsername || undefined,
          password: regPassword,
          confirmPassword: regConfirmPassword,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر إنشاء الحساب — حاول مجدداً");
        return;
      }
      setRegPassword("");
      setRegConfirmPassword("");
      onAuthenticated(data?.user ?? null);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  // (7-a) الخطوة 1 — طلب رمز الاستعادة
  const handleForgotSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: forgotEmail }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "تعذّر طلب رمز الاستعادة — حاول مجدداً");
        return;
      }
      if (typeof data?.dev_token === "string" && data.dev_token) {
        setForgotToken(data.dev_token);
        setForgotStep(2);
        setNotice(data?.dev_note_ar ?? "تم توليد رمز الاستعادة");
      } else {
        setNotice(data?.message ?? "إذا كان البريد مسجلاً سيصلك رمز إعادة التعيين");
      }
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  // (7-a) الخطوة 2 — تعيين كلمة مرور جديدة
  const handleResetSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (forgotNewPassword !== forgotConfirmPassword) {
      setError("كلمة المرور وتأكيدها غير متطابقتين");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: forgotToken,
          newPassword: forgotNewPassword,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "رمز غير صالح أو منتهي — اطلب رمزاً جديداً");
        return;
      }
      setAuthMode("login");
      setEmail(forgotEmail);
      setPassword("");
      setForgotStep(1);
      setForgotToken(null);
      setForgotNewPassword("");
      setForgotConfirmPassword("");
      setError(null);
      setNotice(data?.message ?? "تم إعادة تعيين كلمة المرور بنجاح");
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { setError(null); setNotice(null); } onOpenChange(v); }}>
<DialogContent
          dir="rtl"
          className="max-w-md rounded-[32px] border-sovereign-gold/20 bg-sovereign-obsidian/95 p-8 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl"
        >
          <DialogHeader className="text-right">
            <DialogTitle className="text-lg font-black tracking-tight text-sovereign-gold">
              {authMode === "login"
                ? "تسجيل الدخول"
                : authMode === "register"
                  ? "إنشاء حساب جديد"
                  : authMode === "phone"
                    ? "الدخول برقم الهاتف"
                    : "استعادة كلمة المرور"}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-white/50">
              {authMode === "login"
                ? "أدخل بيانات حسابك السيادي للوصول إلى لوحة الثقة والكتالوج والمحفظة"
                : authMode === "register"
                  ? "أنشئ حسابك السيادي — الاسم والبريد وكلمة المرور، وستدخل مباشرة إلى لوحة الثقة"
                  : authMode === "phone"
                    ? "أدخل رقم هاتفك الجزائري — سنرسل لك رمز تحقق من ستة أرقام"
                    : "أدخل بريدك لتوليد رمز الاستعادة ثم عيّن كلمة مرور جديدة"}
            </DialogDescription>
          </DialogHeader>

          {authMode === "phone" ? (
            <div className="space-y-5">
              <PhoneAuthForm onAuthed={onAuthenticated} />
            </div>
          ) : (
          <form
            onSubmit={
              authMode === "login"
                ? handleLoginSubmit
                : authMode === "register"
                  ? handleRegisterSubmit
                  : forgotStep === 1
                    ? handleForgotSubmit
                    : handleResetSubmit
            }
            className="space-y-5"
            noValidate
          >
            {authMode === "login" && (
              <>
            <div className="space-y-2">
              <Label
                htmlFor="email"
                className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
              >
                البريد الإلكتروني
              </Label>
              <Input
                id="email"
                type="email"
                dir="ltr"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@standard.dz"
                className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
              />
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="password"
                className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
              >
                كلمة المرور
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  dir="ltr"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 pe-12 focus-visible:ring-sovereign-gold"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"
                  }
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-white/40 transition hover:text-sovereign-gold"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
              </>
            )}

            {authMode === "register" && (
              <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label
                    htmlFor="reg-first-name"
                    className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                  >
                    الاسم الأول
                  </Label>
                  <Input
                    id="reg-first-name"
                    type="text"
                    autoComplete="given-name"
                    value={regFirstName}
                    onChange={(e) => setRegFirstName(e.target.value)}
                    placeholder="أمين"
                    className="h-12 rounded-2xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                </div>
                <div className="space-y-2">
                  <Label
                    htmlFor="reg-last-name"
                    className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                  >
                    الاسم الأخير
                  </Label>
                  <Input
                    id="reg-last-name"
                    type="text"
                    autoComplete="family-name"
                    value={regLastName}
                    onChange={(e) => setRegLastName(e.target.value)}
                    placeholder="بلحاج"
                    className="h-12 rounded-2xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label
                  htmlFor="reg-email"
                  className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                >
                  البريد الإلكتروني
                </Label>
                <Input
                  id="reg-email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="user@standard.dz"
                  className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
              </div>

              <div className="space-y-2">
                <Label
                  htmlFor="reg-username"
                  className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                >
                  اسم المستخدم <span className="text-white/30">(اختياري)</span>
                </Label>
                <Input
                  id="reg-username"
                  type="text"
                  dir="ltr"
                  autoComplete="username"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder="يُشتق من بريدك إن تركته فارغاً"
                  className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
              </div>

              <div className="space-y-2">
                <Label
                  htmlFor="reg-password"
                  className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                >
                  كلمة المرور
                </Label>
                <Input
                  id="reg-password"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="8 أحرف على الأقل"
                  className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
              </div>

              <div className="space-y-2">
                <Label
                  htmlFor="reg-confirm-password"
                  className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                >
                  تأكيد كلمة المرور
                </Label>
                <Input
                  id="reg-confirm-password"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
              </div>
              </>
            )}

            {/* (7-a) وضع الاستعادة — خطوتان: طلب الرمز ثم كلمة مرور جديدة */}
            {authMode === "forgot" && forgotStep === 1 && (
              <div className="space-y-2">
                <Label
                  htmlFor="forgot-email"
                  className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                >
                  البريد الإلكتروني
                </Label>
                <Input
                  id="forgot-email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="user@standard.dz"
                  className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
              </div>
            )}

            {authMode === "forgot" && forgotStep === 2 && (
              <>
                <div className="space-y-2">
                  <Label
                    htmlFor="forgot-token"
                    className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                  >
                    رمز الاستعادة
                  </Label>
                  <Input
                    id="forgot-token"
                    dir="ltr"
                    readOnly
                    value={forgotToken ?? ""}
                    className="h-12 rounded-2xl border-sovereign-gold/25 bg-sovereign-gold/5 text-left font-mono text-[11px] text-sovereign-gold/90 focus-visible:ring-sovereign-gold"
                  />
                </div>
                <div className="space-y-2">
                  <Label
                    htmlFor="forgot-new-pw"
                    className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                  >
                    كلمة المرور الجديدة
                  </Label>
                  <Input
                    id="forgot-new-pw"
                    type="password"
                    dir="ltr"
                    autoComplete="new-password"
                    required
                    value={forgotNewPassword}
                    onChange={(e) => setForgotNewPassword(e.target.value)}
                    placeholder="8 أحرف على الأقل مع رقم"
                    className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                </div>
                <div className="space-y-2">
                  <Label
                    htmlFor="forgot-confirm-pw"
                    className="text-[11px] font-black uppercase tracking-[0.15em] text-white/60"
                  >
                    تأكيد كلمة المرور
                  </Label>
                  <Input
                    id="forgot-confirm-pw"
                    type="password"
                    dir="ltr"
                    autoComplete="new-password"
                    required
                    value={forgotConfirmPassword}
                    onChange={(e) => setForgotConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                  />
                </div>
              </>
            )}

            <SovereignButton
              type="submit"
              variant="primary"
              size="md"
              isLoading={submitting}
              withShimmer
              className="w-full"
            >
              {authMode === "login"
                ? "دخول"
                : authMode === "register"
                  ? "إنشاء الحساب"
                  : forgotStep === 1
                    ? "أرسل رمز الاستعادة"
                    : "إعادة تعيين كلمة المرور"}
            </SovereignButton>

          </form>
          )}

          {/* مبدّل الوضع: دخول ⇄ هاتف ⇄ إنشاء حساب */}
          <div className="mt-5 flex flex-col items-center gap-2">
            {authMode === "login" && (
              <button
                type="button"
                onClick={() => {
                  setAuthMode("forgot");
                  setForgotStep(1);
                  setForgotToken(null);
                  setNotice(null);
                  setError(null);
                }}
                className="text-[11px] font-bold text-white/45 underline-offset-4 transition hover:text-sovereign-gold hover:underline"
              >
                نسيت كلمة المرور؟
              </button>
            )}
            {(authMode === "login" || authMode === "phone") && (
              <button
                type="button"
                onClick={() => {
                  setAuthMode((m) => (m === "login" ? "phone" : "login"));
                  setNotice(null);
                  setError(null);
                }}
                className="text-[11px] font-bold text-white/45 underline-offset-4 transition hover:text-sovereign-gold hover:underline"
              >
                {authMode === "login"
                  ? "الدخول برقم الهاتف"
                  : "تسجيل الدخول بالبريد الإلكتروني"}
              </button>
            )}
            {(authMode === "login" || authMode === "register") && (
              <button
                type="button"
                onClick={() => {
                  setAuthMode((m) => (m === "login" ? "register" : "login"));
                  setForgotStep(1);
                  setForgotToken(null);
                  setNotice(null);
                  setError(null);
                }}
                className="text-center text-[11px] font-bold text-sovereign-gold/80 underline-offset-4 transition hover:text-sovereign-gold hover:underline"
              >
                {authMode === "login" ? "إنشاء حساب جديد" : "تسجيل الدخول"}
              </button>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-right"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
              <p className="text-xs font-bold leading-relaxed text-red-300">{error}</p>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mt-5 flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-right"
            >
              <p className="text-xs font-bold leading-relaxed text-emerald-300">{notice}</p>
            </div>
          )}

          {/* الدخول عبر Google (1-e) — وضعا الدخول والهاتف */}
          {(authMode === "login" || authMode === "phone") && (
            <div className="mt-5 space-y-3">
              <div className="flex items-center gap-3" aria-hidden="true">
                <span className="h-px flex-1 bg-white/10" />
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/35">
                  أو
                </span>
                <span className="h-px flex-1 bg-white/10" />
              </div>
              <GoogleAuthButton onError={setError} />
            </div>
          )}

          {/* Demo accounts quick-fill — وضع الدخول فقط */}
          {authMode === "login" && (
            <div className="mt-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <p className="mb-3 text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                حسابات تجريبية — اضغط للتعبئة
              </p>
              <div className="flex flex-col gap-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(acc.password);
                      setError(null);
                    }}
                    className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-4 py-2.5 text-right transition hover:border-sovereign-gold/40 hover:bg-sovereign-gold/5"
                  >
                    <span className="text-[11px] font-bold text-white/70">
                      {acc.label}
                    </span>
                    <span dir="ltr" className="text-[11px] font-mono text-sovereign-gold/80">
                      {acc.email}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
  );
}
