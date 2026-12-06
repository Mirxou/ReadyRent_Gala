"use client";

import { ParticleField } from '@/components/ui/particle-field';

// ملاحظة: كان هذا التخطيط motion.div بحالة initial opacity:0 — أي أن كل صفحات
// المصادقة (دخول/تسجيل/نسيت كلمة المرور) كانت تُرسَل من الخادم مخفية تماماً!
// على اتصال بطيء (شبكة الجوال المعروضة في لقطات المستخدم ~6-24 KB/s) يستغرق
// تحميل حزمة الجافاسكريبت دقائق، فتبقى صفحة الدخول فارغة تماماً (الشكوى الحالية).
// الآن الحركة CSS خالصة تعمل فور تحميل الورقة الأنيقة دون أي جافاسكريبت.
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen flex items-center justify-center bg-background overflow-hidden p-4">
      <ParticleField />

      {/* Central Glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-sovereign-gold/20 blur-[120px] rounded-full z-0 opacity-50" />

      <div className="w-full max-w-md relative z-10 animate-fade-up">
        {children}
      </div>
    </div>
  );
}
