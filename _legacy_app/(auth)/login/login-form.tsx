"use client";

import { useEffect, useRef, useState } from 'react';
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

// apiFetch (lib/api.ts) يعيد { data, status, meta }:
// - نجاح: يفكّ الغلاف السيادي → data = { user, access_token }, status = 200
// - خطأ (429/401/…): الغلاف يصل كاملاً داخل data → { success:false, code, message_ar, retry_after_ms… }
// - فشل شبكي: { data:{error}, status:0, meta:{failed:true} }
interface LoginApiResult {
  status?: number;
  meta?: { failed?: boolean };
  data?: {
    success?: boolean;
    code?: string;
    message_ar?: string;
    message?: string;
    retry_after_ms?: number;
    user?: unknown;
    access_token?: string;
  } | null;
}
export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get('redirect') || searchParams.get('callbackUrl') || '/';
  const { setAuth } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rateLimitCountdown, setRateLimitCountdown] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>();

  // علامة تملّك الجسر لهذا النموذج: جسر الدخول بدون جافاسكريبت (في <head>
  // الجذري) يملك الإرسال حتى تُضبط هذه العلامة عند التركيب — أي أن معالج
  // onSubmit قد صار حياً. لا نستخدم __stdHydrated العام هنا: عبر التنقل
  // الداخلي يكون صحيحاً من الصفحة السابقة بينما حزمة هذا النموذج لم تصل.
  useEffect(() => {
    formRef.current?.setAttribute('data-rhf-bound', '1');
  }, []);

  const onSubmit = async (data: LoginForm) => {
    setIsLoading(true);
    try {
      const response = await authApi.login({ email: data.email, password: data.password }) as unknown as LoginApiResult;

      // apiFetch (lib/api.ts) يعيد { data, status, meta } — ليست الغلاف الخام.
      const httpStatus = response.status ?? 0;
      const env = response.data || {};

      // فشل شبكي (fetch رمى داخل apiFetch → status 0)
      if (response.meta?.failed || httpStatus === 0) {
        toast.error('خطأ في الاتصال بالخادم');
        return;
      }

      if (httpStatus === 429 || env.code === 'RATE_LIMITED') {
        // Rate limited
        const retryMs = env.retry_after_ms || 60000;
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

      if (httpStatus >= 400 || env.success === false) {
        toast.error(env.message_ar || env.message || 'بيانات الدخول غير صحيحة');
        return;
      }

      const user = env.user;
      if (!user) {
        toast.error('بيانات الدخول غير صحيحة');
        return;
      }

      // Dual-track auth: keep the signed token for the Bearer channel
      // (preview iframes block the session cookie). HttpOnly cookie still
      // set server-side for same-origin/production usage.
      const accessToken = env.access_token;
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

        <form ref={formRef} onSubmit={handleSubmit(onSubmit)} data-login-form="1" className="space-y-6">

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

          {/* حالة الدخول — يكتب فيها جسر الدخول بدون جافاسكريبت (في <head>
              الجذري) قبل أن يجهز React النموذج؛ العلامة data-rhf-bound فوق
              تُضبط عند التركيب فينسحب الجسر ويملك React الإرسال
              (الترطيق لا يتحقق من الأنماط المضمّنة فلا تعارض) */}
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
    </div>
  );
}
