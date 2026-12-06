"use client";

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { SovereignButton } from '@/shared/components/sovereign/sovereign-button';
import { GlassPanel } from '@/shared/components/sovereign/glass-panel';
import { authApi } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { toast } from 'sonner';
import { Eye, EyeOff, LockKeyhole, Mail, ArrowLeft } from 'lucide-react';

interface LoginForm {
  email: string;
  password: string;
}

// ═══════════════════════════════════════════════════════════════
// جسر الدخول بدون جافاسكريبت — No-JS Login Bridge
// ═══════════════════════════════════════════════════════════════
// المشكلة (dev.log أثبتها): على شبكة المستخدم البطيئة جداً (6-24 KB/s)
// يظهر النموذج فوراً عبر SSR+CSS لكن react-hook-form لم يرتبط بعد عند
// الضغط على «فتح البوابة» → المتصفح يرسل النموذج إرسالاً أصلياً GET
// فيُعاد تحميل الصفحة والبريد وكلمة المرور يظهران في الرابط:
//   GET /login?email=...&password=... 200  ← ولا يحدث أي دخول فعلي
// الحل: هذا السكربت المضمّن يعمل لحظة تحليل الـ HTML (قبل أي bundle)،
// يعترض الإرسال قبل الترطيق، وينفّذ الدخول بنفسه عبر fetch (واجهة
// المتصفح لا حزمة لها)، يخزن التوكن وحالة الجلسة في localStorage بنفس
// شكل متجر zustand، ثم ينتقل إلى الصفحة المطلوبة — دخول كامل بصفر
// جافاسكريبت مُحمَّل. بعد الترطيق ينسحب السكربت ويترك النموذج لـ React.
const LOGIN_NOJS_SCRIPT = `
(function () {
  try {
    if (window.__stdLoginNoJS) return;
    window.__stdLoginNoJS = true;

    var busy = false;

    function status(form, msg, isErr) {
      var el = form.querySelector('[data-login-status]');
      if (!el) return;
      el.textContent = msg;
      el.style.display = 'block';
      el.style.color = isErr ? '#e11d48' : 'rgba(120,113,108,0.95)';
    }

    document.addEventListener('submit', function (e) {
      try {
        var form = e.target;
        if (!form || form.getAttribute('data-login-form') !== '1') return;
        if (window.__stdHydrated) return; // React owns submits after hydration
        e.preventDefault(); // block the native GET submit (creds in URL + reload)
        if (busy) return;

        var emailEl = form.querySelector('[name=email]');
        var passEl = form.querySelector('[name=password]');
        var email = emailEl && emailEl.value ? emailEl.value.trim() : '';
        var password = passEl && passEl.value ? passEl.value : '';
        if (!email || !password) {
          status(form, 'أدخل البريد الإلكتروني وكلمة المرور أولاً', true);
          return;
        }

        busy = true;
        var btn = form.querySelector('[type=submit]');
        var btnOrig = btn ? btn.textContent : '';
        if (btn) btn.textContent = '... جارٍ فتح البوابة';

        var cb = '/';
        try {
          var q = new URLSearchParams(window.location.search);
          cb = q.get('redirect') || q.get('callbackUrl') || '/';
        } catch (e2) {}

        fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, password: password })
        })
          .then(function (r) {
            return r.json().then(function (j) { return { ok: r.ok, j: j || {} }; });
          })
          .then(function (res) {
            var j = res.j;
            if (res.ok && j.success && j.data && j.data.user) {
              try {
                if (j.data.access_token) localStorage.setItem('st-access-token', j.data.access_token);
                var u = j.data.user;
                localStorage.setItem('auth-storage-v2', JSON.stringify({
                  state: {
                    user: {
                      id: u.id,
                      username: u.username,
                      role: u.role,
                      is_verified: u.is_verified,
                      trust_score: u.trust_score
                    },
                    isAuthenticated: true
                  },
                  version: 0
                }));
              } catch (e3) {}
              window.location.replace(cb);
              return;
            }
            busy = false;
            if (btn) btn.textContent = btnOrig;
            var msg = j.message_ar || j.message_en || 'بيانات الدخول غير صحيحة';
            if (j.retry_after_ms) {
              var sec = Math.ceil(j.retry_after_ms / 1000);
              msg = 'محاولات كثيرة. حاول بعد ' + sec + ' ثانية.';
            }
            status(form, msg, true);
          })
          .catch(function () {
            busy = false;
            if (btn) btn.textContent = btnOrig;
            status(form, 'خطأ في الاتصال بالخادم', true);
          });
      } catch (e4) {}
    }, true);
  } catch (e5) {}
})();
`;

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get('redirect') || searchParams.get('callbackUrl') || '/';
  const { setAuth } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rateLimitCountdown, setRateLimitCountdown] = useState(0);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>();

  const onSubmit = async (data: LoginForm) => {
    setIsLoading(true);
    try {
      const response = await authApi.login({ email: data.email, password: data.password });

      // apiFetch returns { data, status, meta } — NOT the raw sovereign envelope.
      // Success envelopes are unwrapped (data = { user }); error envelopes arrive
      // whole inside `data` (with message_ar). Handle both correctly.
      if (response.status === 429) {
        // Rate limited
        const retryMs = (response.data as Record<string, unknown> | null)?.retry_after_ms as number || 60000;
        const retrySec = Math.ceil(retryMs / 1000);
        setRateLimitCountdown(retrySec);
        const interval = setInterval(() => {
          setRateLimitCountdown((prev) => {
            if (prev <= 1) { clearInterval(interval); return 0; }
            return prev - 1;
          });
        }, 1000);
        toast.error(`محاولات كثيرة. حاول بعد ${retrySec} ثانية.`);
        return;
      }

      if (response.meta?.failed || response.status === 0) {
        toast.error('خطأ في الاتصال بالخادم');
        return;
      }

      if (response.status >= 400) {
        // Error envelope arrived whole inside `data`
        const errEnvelope = (response.data as { message_ar?: string; message?: string } | null);
        toast.error(errEnvelope?.message_ar || errEnvelope?.message || 'بيانات الدخول غير صحيحة');
        return;
      }

      const user = (response.data as { user?: unknown; access_token?: string } | null)?.user;
      if (!user) {
        toast.error('بيانات الدخول غير صحيحة');
        return;
      }

      // Dual-track auth: keep the signed token for the Bearer channel
      // (preview iframes block the session cookie). HttpOnly cookie still
      // set server-side for same-origin/production usage.
      const accessToken = (response.data as { access_token?: string } | null)?.access_token;
      setAuth(user as never, accessToken);
      toast.success('تم الدخول بنجاح');
      router.push(callbackUrl);
    } catch (_error) {
      toast.error('خطأ في الاتصال بالخادم');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center relative overflow-hidden bg-sovereign-gold">
      {/* Dynamic Background */}
      <div className="absolute inset-0 bg-background">
        <div className="absolute inset-0 bg-gradient-to-br from-sovereign-gold via-background to-sovereign-charcoal opacity-90" />
      </div>

      {/* CSS-only entrance (كان motion.div بحالة opacity:0 يُرسَل من الخادم
          فتبقى صفحة الدخول فارغة على الشبكات البطيئة حتى تحميل JS) */}
      <div className="w-full max-w-md p-6 relative z-10 animate-fade-up">
        <GlassPanel gradientBorder className="p-10 border-sovereign-gold/20 shadow-2xl shadow-sovereign-black/50">

          <div className="text-center mb-10">
            <h1 className="text-4xl font-black tracking-tight mb-2 text-foreground">
              STANDARD<span className="text-sovereign-gold">.</span>
            </h1>
            <p className="text-sovereign-gold/80 text-sm font-medium tracking-widest uppercase">
              بوابة الدخول الآمن
            </p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} data-login-form="1" className="space-y-6">

            {/* Email Field */}
            <div className="space-y-2">
              <div className="relative group">
                <Mail className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
                <input
                  {...register('email', {
                    required: 'البريد الإلكتروني مطلوب',
                    pattern: {
                      value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                      message: 'صيغة البريد الإلكتروني غير صحيحة',
                    },
                  })}
                  type="email"
                  placeholder="البريد الإلكتروني الرسمي"
                  autoComplete="email"
                  dir="ltr"
                  className="w-full h-14 pr-12 pl-4 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right placeholder:text-muted-foreground/50"
                />
              </div>
              {errors.email && (
                <p className="text-destructive text-xs text-right pr-2">{errors.email.message}</p>
              )}
            </div>

            {/* Password Field */}
            <div className="space-y-2">
              <div className="relative group">
                <LockKeyhole className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
                <input
                  {...register('password', {
                    required: 'رمز الدخول مطلوب',
                    minLength: {
                      value: 6,
                      message: 'رمز الدخول يجب أن يكون 6 أحرف على الأقل',
                    },
                  })}
                  type={showPassword ? 'text' : 'password'}
                  placeholder="رمز الدخول"
                  autoComplete="current-password"
                  className="w-full h-14 pr-12 pl-12 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right placeholder:text-muted-foreground/50 font-sans"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
              {errors.password && (
                <p className="text-destructive text-xs text-right pr-2">{errors.password.message}</p>
              )}
            </div>

            {/* Forgot Password Link */}
            <div className="text-left">
              <Link
                href="/forgot-password"
                className="text-sm text-muted-foreground hover:text-sovereign-gold transition-colors inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                نسيت كلمة المرور؟
              </Link>
            </div>

            <SovereignButton
              type="submit"
              variant="primary"
              size="lg"
              className="w-full mt-4"
              isLoading={isLoading || rateLimitCountdown > 0}
              disabled={rateLimitCountdown > 0}
              withShimmer
            >
              {rateLimitCountdown > 0
                ? `انتظر ${rateLimitCountdown} ثانية`
                : 'فتح البوابة'
              }
            </SovereignButton>

            {/* حالة الدخول — يكتب فيها جسر الدخول بدون جافاسكريبت قبل الترطيق
                (style فقط: الترطيق لا يتحقق من الأنماط المضمّنة فلا تعارض) */}
            <div
              data-login-status
              style={{ display: 'none' }}
              className="text-sm text-center leading-relaxed pt-1"
              aria-live="polite"
            />

          </form>

          <div className="mt-8 text-center text-sm">
            <Link href="/register" className="text-muted-foreground hover:text-sovereign-gold transition-colors">
              طلب عضوية جديدة
            </Link>
          </div>

        </GlassPanel>
      </div>

      {/* جسر الدخول بدون جافاسكريبت — يعمل فور تحليل HTML قبل أي bundle */}
      <script dangerouslySetInnerHTML={{ __html: LOGIN_NOJS_SCRIPT }} />
    </div>
  );
}
