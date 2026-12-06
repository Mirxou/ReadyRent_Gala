import { ParticleField } from '@/components/ui/particle-field';

// ملاحظة: كان هذا التخطيط motion.div بحالة initial opacity:0 — أي أن كل صفحات
// المصادقة (دخول/تسجيل/نسيت كلمة المرور) كانت تُرسَل من الخادم مخفية تماماً!
// على اتصال بطيء (شبكة الجوال المعروضة في لقطات المستخدم ~6-24 KB/s) يستغرق
// تحميل حزمة الجافاسكريبت دقائق، فتبقى صفحة الدخول فارغة تماماً (الشكوى الحالية).
// الآن الحركة CSS خالصة تعمل فور تحميل الورقة الأنيقة دون أي جافاسكريبت.

// ⚠️ هذا التخطيط الآن مُكوِّن خادم (Server Component) — إجباري:
// React 19 يرفض وسوم <script> داخل مكوّنات العميل ("Scripts inside React
// components are never executed when rendering on the client") — الخطأ الذي
// ظهر في وحدة تحكم المستخدم عند الترطيق فقتل الترطيق كاملاً وبقي النموذج بلا
// معالج → إرسال أصلي GET → «لا يحدث شيء، تُعاد تحميل الصفحة فقط».
// بجعله خادماً يُسلسَل السكربت في HTML الأولي وينفَّذ عند التحليل قبل أي حزمة،
// ولا يمر أبداً في شجرة العميل فلا خطأ ولا فشل ترطيق.

// ═══════════════════════════════════════════════════════════════
// جسر حجز الإرسال — Submit Hold Bridge (للنماذج غير نموذج الدخول)
// ═══════════════════════════════════════════════════════════════
// قبل الترطيق لا يزال زر «إرسال» في التسجيل/نسيت/تغيير كلمة المرور بلا معالج،
// فيرسله المتصفح إرسالاً أصلياً GET فتظهر كل الحقول (ومنها كلمة المرور!) في
// الرابط ويُفقد الإرسال. هذا السكربت المضمّن يعترض الإرسال لحظة تحليل الـ HTML،
// يعرض «جارٍ تجهيز النموذج»، ثم فور اكتمال الترطيق يعيد إرساله عبر
// requestSubmit فيتولاه React/react-hook-form بالقيم نفسها المحفوظة في الحقول.
// (نموذج الدخول نفسه لديه جسر أدق في صفحته ينفّذ الدخول فوراً بصفر جافاسكريبت.)
const AUTH_HOLD_SCRIPT = `
(function () {
  try {
    if (window.__stdAuthHold) return;
    window.__stdAuthHold = true;

    var held = null;

    document.addEventListener('submit', function (e) {
      try {
        var form = e.target;
        if (!form || form.tagName !== 'FORM') return;
        if (form.getAttribute('data-login-form') === '1') return; // login has its own full no-JS path
        if (window.__stdHydrated && !held) return; // normal React path after hydration
        e.preventDefault(); // never allow a native GET submit (creds would leak into the URL)
        if (held) return;

        held = form;
        var btn = form.querySelector('[type=submit]');
        if (btn) btn.textContent = '... جارٍ تجهيز النموذج';

        var t = setInterval(function () {
          if (!held) { clearInterval(t); return; }
          if (window.__stdHydrated) {
            clearInterval(t);
            setTimeout(function () {
              var f = held; held = null;
              if (f) { try { if (f.requestSubmit) f.requestSubmit(); } catch (e2) {} }
            }, 700);
          }
        }, 300);

        // رسالة لطف إذا ظلت الشبكة زاحفة أكثر من 30 ثانية
        setTimeout(function () {
          if (held && !window.__stdHydrated) {
            var b = held.querySelector('[type=submit]');
            if (b) b.textContent = 'الشبكة بطيئة جداً — بانتظار اكتمال التحميل';
          }
        }, 30000);
      } catch (e3) {}
    }, true);
  } catch (e4) {}
})();
`;

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen flex items-center justify-center bg-background overflow-hidden p-4">
      {/* ParticleField مكوّن عميل — استيراده من مكوّن خادم هو النمط القياسي */}
      <ParticleField />

      {/* Central Glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-sovereign-gold/20 blur-[120px] rounded-full z-0 opacity-50" />

      <div className="w-full max-w-md relative z-10 animate-fade-up">
        {children}
      </div>

      {/* جسر حجز الإرسال — يُسلسَل من الخادم في HTML الأولي وينفَّذ عند التحليل
          قبل أي حزمة جافاسكريبت، ولا يُرسم على العميل إطلاقاً */}
      <script dangerouslySetInnerHTML={{ __html: AUTH_HOLD_SCRIPT }} />
    </div>
  );
}
