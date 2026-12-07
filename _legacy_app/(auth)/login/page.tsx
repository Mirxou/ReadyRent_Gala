import { Suspense } from 'react';
import LoginForm from './login-form';

// لا يوجد هنا أي وسم <script> عمداً:
// جسر الدخول بدون جافاسكريبت انتقل إلى <head> في app/layout.tsx (الجذر).
// السبب: الوصول إلى /login غالباً يتم عبر <Link> (تنقل عميل) — وسكربت داخل
// هذه الصفحة يُرسم حينها على العميل عبر RSC، و React 19 يرفض تنفيذ وسوم
// <script> وقت الرسم على العميل («Scripts inside React components are never
// executed when rendering on the client») فلا يتسلّح الجسر إطلاقاً عبر
// التنقل الداخلي. في <head> الجذري يُسلسَل في HTML كل تحميل صلب ويبقى
// مستمعه حياً عبر كل التنقلات اللاحقة.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
