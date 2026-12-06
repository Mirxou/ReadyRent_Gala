import { Suspense } from 'react';
import LoginForm from './login-form';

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
//
// ⚠️ يجب أن يبقى هذا الملف مكوّن خادم (بلا "use client"):
// React 19 يرفع وسوم <script> داخل مكوّنات العميل وقت رسمها على العميل
// («Scripts inside React components are never executed when rendering on
// the client») — وهو الخطأ الذي ظهر في وحدة تحكم المستخدم عند الترطيق
// ففشل الترطيق وبقي النموذج بلا معالج → إرسال GET أصلي → تحديث الصفحة
// فقط دون دخول. من الخادم يُسلسَل السكربت في HTML الأولي وينفَّذ فور
// التحليل، ولا يمر في شجرة العميل مطلقاً فلا يتعطل الترطيق.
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
  return (
    <>
      {/* نموذج الدخول — مكوّن عميل داخل حدّ Suspense (useSearchParams) */}
      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>

      {/* جسر الدخول بدون جافاسكريبت — يُسلسَل من الخادم في HTML الأولي
          وينفَّذ فور تحليل الصفحة قبل تحميل أي حزمة جافاسكريبت */}
      <script dangerouslySetInnerHTML={{ __html: LOGIN_NOJS_SCRIPT }} />
    </>
  );
}
