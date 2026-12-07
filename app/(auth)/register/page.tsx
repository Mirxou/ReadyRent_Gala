"use client";

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';

interface RegisterForm {
  first_name: string;
  email: string;
  phone_number: string;
  password: string;
  password_confirm: string;
  business_name?: string;
  city?: string;
}
import { SovereignButton } from '@/shared/components/sovereign/sovereign-button';
import { GlassPanel } from '@/shared/components/sovereign/glass-panel';
import { authApi } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { toast } from 'sonner';
import { LockKeyhole, Mail, User, Phone, Store, Building2, MapPin } from 'lucide-react';

type AccountType = 'customer' | 'vendor';

export default function RegisterPage() {
  const router = useRouter();
  const { setAuth } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);
  const [accountType, setAccountType] = useState<AccountType>('customer');
  const formRef = useRef<HTMLFormElement>(null);

  const { register, handleSubmit, watch } = useForm<RegisterForm>();
  const passwordValue = watch('password');

  // علامة تملّك جسر حجز الإرسال (في <head> الجذري): حتى تُضبط هذه العلامة
  // عند التركيب، يحجز الجسر أي إرسال للنموذج (منعاً لـ GET الأصلي الذي
  // يكشف كلمة المرور في الرابط) ثم يعيد إرساله عبر requestSubmit فور
  // تجهيز معالج React — أمر حاسم على الشبكات البطيئة جداً.
  useEffect(() => {
    formRef.current?.setAttribute('data-rhf-bound', '1');
  }, []);

  const onSubmit = async (data: RegisterForm) => {
    setIsLoading(true);
    try {
      const registerData: Record<string, string | undefined> = {
        email: data.email,
        password: data.password,
        password_confirm: data.password_confirm,
        first_name: data.first_name,
        phone: data.phone_number,
        username: data.first_name ? data.first_name.replace(/\s+/g, '_') : undefined,
      };
      if (accountType === 'vendor') {
        registerData.role = 'vendor';
        registerData.business_name = data.business_name || data.first_name;
        registerData.city = data.city || undefined;
      }
      const response = await authApi.register(registerData);

      // apiFetch returns { data, status, meta } — NOT the raw sovereign envelope.
      // Success envelopes are unwrapped (data = { user }); error envelopes arrive
      // whole inside `data` (with message_ar). Handle both correctly.
      if (response.status === 429) {
        // Rate limited
        const msg = (response.data as Record<string, unknown> | null)?.message_ar as string || 'محاولات تسجيل كثيرة. حاول بعد ساعة.';
        toast.error(String(msg));
        return;
      }

      if (response.meta?.failed || response.status === 0) {
        toast.error('خطأ في الاتصال بالخادم');
        return;
      }

      if (response.status >= 400) {
        // Error envelope arrived whole inside `data`
        const errEnvelope = (response.data as { message_ar?: string; message?: string } | null);
        toast.error(errEnvelope?.message_ar || errEnvelope?.message || 'فشل إنشاء الهوية. تحقق من المدخلات.');
        return;
      }

      const user = (response.data as { user?: unknown } | null)?.user;
      if (!user) {
        router.push('/login');
        return;
      }

      // Dual-track auth: keep the signed token for the Bearer channel
      // (preview iframes block the session cookie).
      const accessToken = (response.data as { access_token?: string } | null)?.access_token;
      setAuth(user as never, accessToken);
      toast.success(accountType === 'vendor' ? 'تم إنشاء حساب المورد بنجاح' : 'تم إنشاء الهوية السيادية بنجاح');
      router.push(accountType === 'vendor' ? '/vendors/dashboard' : '/');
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
        <div className="absolute inset-0 bg-gradient-to-tl from-sovereign-charcoal via-background to-sovereign-gold opacity-90" />
      </div>

      {/* CSS-only entrance (كان motion.div بحالة opacity:0 يُرسَل من الخادم
          فتبقى صفحة التسجيل فارغة على الشبكات البطيئة) */}
      <div className="w-full max-w-md p-6 relative z-10 animate-fade-up">
        <GlassPanel gradientBorder className="p-10 border-sovereign-gold/20 shadow-2xl shadow-sovereign-black/50">

          <div className="text-center mb-10">
            <h1 className="text-3xl font-black tracking-tight mb-2 text-foreground">
              انضم إلى النخبة
            </h1>
            <p className="text-sovereign-gold/80 text-xs font-medium tracking-widest uppercase">
              بروتوكول إنشاء الهوية
            </p>
          </div>

          <form ref={formRef} onSubmit={handleSubmit(onSubmit)} className="space-y-4">

            {/* Account type: customer / vendor */}
            <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="نوع الحساب">
              <button
                type="button"
                role="radio"
                aria-checked={accountType === 'customer'}
                onClick={() => setAccountType('customer')}
                className={`flex items-center gap-2.5 h-12 px-4 rounded-xl border transition-all text-sm font-medium ${
                  accountType === 'customer'
                    ? 'border-sovereign-gold/60 bg-sovereign-gold/10 text-sovereign-gold shadow-[0_0_18px_-6px_rgba(212,175,55,0.45)]'
                    : 'border-white/10 bg-background/50 text-muted-foreground hover:border-sovereign-gold/30'
                }`}
              >
                <User className="w-4 h-4 shrink-0" />
                <span>عميل</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={accountType === 'vendor'}
                onClick={() => setAccountType('vendor')}
                className={`flex items-center gap-2.5 h-12 px-4 rounded-xl border transition-all text-sm font-medium ${
                  accountType === 'vendor'
                    ? 'border-sovereign-gold/60 bg-sovereign-gold/10 text-sovereign-gold shadow-[0_0_18px_-6px_rgba(212,175,55,0.45)]'
                    : 'border-white/10 bg-background/50 text-muted-foreground hover:border-sovereign-gold/30'
                }`}
              >
                <Store className="w-4 h-4 shrink-0" />
                <span>بائع / مقدم خدمة</span>
              </button>
            </div>

            {/* Vendor business fields */}
            {accountType === 'vendor' && (
              <div className="space-y-4 animate-fade-up">
                <div className="relative group">
                  <Building2 className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
                  <input
                    {...register('business_name')}
                    type="text"
                    placeholder="اسم النشاط التجاري"
                    className="w-full h-12 pr-12 pl-4 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right"
                  />
                </div>
                <div className="relative group">
                  <MapPin className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
                  <input
                    {...register('city')}
                    type="text"
                    placeholder="المدينة (الجزائر، وهران، قسنطينة…)"
                    className="w-full h-12 pr-12 pl-4 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right"
                  />
                </div>
                <p className="text-xs text-muted-foreground text-right leading-relaxed">
                  سيتم إنشاء ملف مورد خاص بك فوراً مع لوحة تحكم لإدارة منتجاتك وحجوزاتك.
                </p>
              </div>
            )}

            {/* Name */}
            <div className="relative group">
              <User className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
              <input
                {...register('first_name')}
                type="text"
                placeholder="الاسم الكامل"
                className="w-full h-12 pr-12 pl-4 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right"
                required
              />
            </div>

            {/* Email */}
            <div className="relative group">
              <Mail className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
              <input
                {...register('email')}
                type="email"
                placeholder="البريد الإلكتروني"
                className="w-full h-12 pr-12 pl-4 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right"
                required
              />
            </div>

            {/* Phone */}
            <div className="relative group">
              <Phone className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
              <input
                {...register('phone_number')}
                type="tel"
                placeholder="رقم الهاتف (+213)"
                className="w-full h-12 pr-12 pl-4 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right"
                required
              />
            </div>

            {/* Password */}
            <div className="relative group">
              <LockKeyhole className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
              <input
                {...register('password', { 
                required: true,
                minLength: { value: 8, message: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل' },
                pattern: { 
                  value: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
                  message: 'يجب أن تحتوي على حرف كبير وصغير ورقم' 
                }
              })}
                type="password"
                placeholder="رمز المرور الآمن"
                className="w-full h-12 pr-12 pl-4 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right font-sans"
                required
              />
            </div>

            {/* Password Confirmation */}
            <div className="relative group">
              <LockKeyhole className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-sovereign-gold transition-colors" />
              <input
                {...register('password_confirm', { 
                  required: 'تأكيد كلمة المرور مطلوب',
                  validate: (val: string) => {
                    return val === passwordValue || 'كلمات المرور غير متطابقة';
                  }
                })}
                type="password"
                placeholder="تأكيد رمز المرور"
                className="w-full h-12 pr-12 pl-4 bg-background/50 border border-white/10 rounded-xl focus:border-sovereign-gold/50 focus:ring-1 focus:ring-sovereign-gold/50 outline-none transition-all text-right font-sans"
              />
            </div>

            <SovereignButton
              type="submit"
              variant="primary"
              size="lg"
              className="w-full mt-6"
              isLoading={isLoading}
              withShimmer
            >
              تأكيد الهوية
            </SovereignButton>

          </form>

          <div className="mt-8 text-center text-sm">
            <Link href="/login" className="text-muted-foreground hover:text-sovereign-gold transition-colors">
              لدي هوية بالفعل؟ تسجيل الدخول
            </Link>
          </div>

        </GlassPanel>
      </div>
    </div>
  );
}
