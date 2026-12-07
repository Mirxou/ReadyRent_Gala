import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/lib/providers";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import Analytics from "@/lib/analytics";
import { GrainOverlay } from "@/components/ui/grain-overlay";
import { PageTransition } from "@/components/ui/page-transition";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3001"),
  title: {
    default: "STANDARD.Rent | معيار السيادة والفخامة",
    template: "%s | STANDARD.Rent",
  },
  description: "المنصة السيادية الأولى لتداول الأصول الفاخرة في الجزائر. نظام بيئي ذكي مدعوم ببروتوكولات الثقة والشفافية الراديكالية.",
  keywords: ["سيادة", "فخامة", "تداول أصول", "الجزائر", "ثقة رقمية", "مبني على الحقائق"],
  authors: [{ name: "STANDARD Sovereign Team" }],
  manifest: "/manifest.json",
  icons: {
    apple: "/icons/icon-192x192.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "STANDARD Sovereign",
  },
  openGraph: {
    type: "website",
    locale: "ar_DZ",
    url: "/",
    siteName: "STANDARD.Rent",
    images: [
      {
        url: "/images/manifesto/frame1.png",
        width: 1200,
        height: 630,
        alt: "STANDARD.Rent Sovereign Manifesto",
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#b89f67",
  width: "device-width",
  initialScale: 1,
  // ♿ ACCESSIBILITY: Removed maximumScale: 1 to allow user zooming (Audit L8)
};

import { SovereignProvider } from "@/contexts/SovereignContext";
import { SystemHaltBanner } from "@/shared/components/sovereign/system-halt-banner";
import { SovereignConcierge } from "@/shared/components/sovereign/sovereign-concierge";
import { RealtimeNotifications } from "@/components/notifications/realtime-notifications";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { SovereignAuthGate } from "@/components/sovereign-auth-gate";

// ═══════════════════════════════════════════════════════════════════
// AUTH-FORM BRIDGES (parse-time, zero-bundle login/submit engines)
// ═══════════════════════════════════════════════════════════════════
// لماذا هنا في <head> وليس داخل صفحة /login؟
// شريط التنقل يصل إلى /login عبر <Link> (تنقل عميل): سكربت داخل صفحة
// (حتى لو مكوّن خادم) يُرسم وقتها على العميل عبر RSC — و React 19 يرفض
// تنفيذ وسوم <script> وقت الرسم على العميل («Scripts inside React
// components are never executed when rendering on the client») — فلا
// يتسلّح الجسر أبداً عبر التنقل الداخلي! هنا في <head> الجذري يُسلسَل في
// HTML كل تحميل صلب لأي صفحة وينفّذ فور تحليلها، ومستمعُه على مستوى
// document يبقى حياً عبر كل التنقلات اللاحقة.
//
// شرط التملّك: علامة لكل نموذج (data-rhf-bound) تضبطها نماذج React عند
// التركيب — لا متغير __stdHydrated العام: عبر التنقل الداخلي يصبح
// __stdHydrated صحيحاً من الصفحة السابقة بينما حزمة نموذج الدخول لم
// تصل بعد، فيقع الإرسال في الفراغ (إرسال GET أصلي). العلامة لكل نموذج
// تحلّل الإشكالية بدقة: الجسر يملك النموذج حتى لحظة تجهيز React له.
const AUTH_FORM_BRIDGES = `
(function () {
  try {
    if (window.__stdLoginNoJS) return;
    window.__stdLoginNoJS = true;

    var busy = false;

    function bridgeStatus(form, msg, isErr) {
      var el = form.querySelector('[data-login-status]');
      if (!el) return;
      el.textContent = msg;
      el.style.display = 'block';
      el.style.color = isErr ? '#e11d48' : 'rgba(120,113,108,0.95)';
    }

    // ── 1) جسر الدخول الكامل بصفر جافاسكريبت ──
    // قبل أن يجهز React نموذج الدخول (data-rhf-bound غير مضبوطة)، هذا
    // المستمع يعترض الإرسال، ينفّذ الدخول بنفسه عبر fetch، يخزن التوكن
    // والجلسة في localStorage (بنفس شكل zustand)، ثم ينتقل للصفحة المطلوبة.
    document.addEventListener('submit', function (e) {
      try {
        var form = e.target;
        if (!form || form.getAttribute('data-login-form') !== '1') return;
        if (form.getAttribute('data-rhf-bound') === '1') return; // React owns it now
        e.preventDefault(); // block the native GET submit (creds in URL + reload)
        if (busy) return;

        var emailEl = form.querySelector('[name=email]');
        var passEl = form.querySelector('[name=password]');
        var email = emailEl && emailEl.value ? emailEl.value.trim() : '';
        var password = passEl && passEl.value ? passEl.value : '';
        if (!email || !password) {
          bridgeStatus(form, 'أدخل البريد الإلكتروني وكلمة المرور أولاً', true);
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
            bridgeStatus(form, msg, true);
          })
          .catch(function () {
            busy = false;
            if (btn) btn.textContent = btnOrig;
            bridgeStatus(form, 'خطأ في الاتصال بالخادم', true);
          });
      } catch (e4) {}
    }, true);

    // ── 2) جسر حجز الإرسال (التسجيل وبقية نماذج المصادقة) ──
    // نموذج غير دخول وبلا معالج React حي: نحجز الإرسال (منع GET الأصلي
    // الذي يكشف كلمة المرور في الرابط) وننتظر ضبط data-rhf-bound ثم نعيد
    // الإرسال عبر requestSubmit فيتولاه React بالقيم نفسها.
    var held = null;

    document.addEventListener('submit', function (e) {
      try {
        var form = e.target;
        if (!form || form.tagName !== 'FORM') return;
        if (form.getAttribute('data-login-form') === '1') return; // login has its own full no-JS path
        if (form.getAttribute('data-rhf-bound') === '1') return; // React handler live
        e.preventDefault(); // never allow a native GET submit (creds would leak into the URL)
        if (held) return;

        held = form;
        var btn = form.querySelector('[type=submit]');
        if (btn) btn.textContent = '... جارٍ تجهيز النموذج';

        var t = setInterval(function () {
          if (!held) { clearInterval(t); return; }
          if (held.getAttribute('data-rhf-bound') === '1') {
            clearInterval(t);
            setTimeout(function () {
              var f = held; held = null;
              if (f) { try { if (f.requestSubmit) f.requestSubmit(); } catch (e2) {} }
            }, 700);
          }
        }, 300);

        // رسالة لطف إذا ظلت الشبكة زاحفة أكثر من 30 ثانية
        setTimeout(function () {
          if (held && held.getAttribute('data-rhf-bound') !== '1') {
            var b = held.querySelector('[type=submit]');
            if (b) b.textContent = 'الشبكة بطيئة جداً — بانتظار اكتمال التحميل';
          }
        }, 30000);
      } catch (e3) {}
    }, true);
  } catch (e5) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Language will be set by client-side store on mount
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        {/* NO-JS + STALLED-JS safety net.
            1) Mark JS availability instantly — if scripts never run,
               globals.css force-reveals SSR content hidden with inline opacity:0.
            2) Slow-JS case (the user's 6–24 KB/s mobile network): the inline
               script ALWAYS runs during HTML parse, so .js alone can't detect
               bundles still loading. We arm a 4s timer — if React never
               hydrated by then (__stdHydrated stays false), .js-stalled is
               added and CSS force-reveals every hidden element so the page
               is never a blank screen while bundles crawl in.
            3) AUTH-BEACON: same parse-time script reads the session token
               from localStorage and adds .authed to <html> instantly — so
               the navbar shows the logged-in state (لوحة التحكم/السلة/خروج)
               BEFORE any bundle loads, and even if bundles never arrive.
               Previously the logged-in navbar only appeared after React
               hydration + zustand rehydration — which on a 6–24 KB/s
               network never completes → the user logs in successfully,
               lands on / and still sees «دخول/التسجيل» → "nothing happened"
               → back to /login → dead loop (dev.log: POST login 200 → GET /
               → GET /login repeating). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{document.documentElement.classList.add('js');" +
              "window.__stdHydrated=false;" +
              "try{if(localStorage.getItem('st-access-token')){document.documentElement.classList.add('authed');}}catch(e2){}" +
              // No-JS logout: the «خروج» button (data-nojs-logout) in the
              // authed navbar must work pre/no-hydration: notify the server
              // (Bearer), wipe local session, drop .authed, reload as guest.
              "document.addEventListener('click',function(e){" +
              "try{" +
              "if(window.__stdHydrated)return;" + // React owns it once hydrated
              "var t=e.target&&e.target.closest?e.target.closest('[data-nojs-logout]'):null;" +
              "if(!t)return;" +
              "e.preventDefault();" +
              "var tok=null;try{tok=localStorage.getItem('st-access-token');}catch(e3){}" +
              "if(tok){fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+tok},keepalive:true}).catch(function(){});}" +
              "try{localStorage.removeItem('st-access-token');localStorage.removeItem('auth-storage-v2');}catch(e4){}" +
              "document.documentElement.classList.remove('authed');" +
              "window.location.replace('/');" +
              "}catch(e5){}" +
              "},true);" +
              "setTimeout(function(){" +
              "if(!window.__stdHydrated)document.documentElement.classList.add('js-stalled');" +
              "},4000);}catch(e){}",
          }}
        />
        {/* AUTH-FORM BRIDGES — login engine + submit hold for auth forms.
            Runs at parse time on EVERY hard load (any page) so its document-
            level listeners stay armed across client-side navigations to
            /login /register — the exact window where the form is visible
            (SSR+CSS) but its React handler bundle hasn't arrived yet on a
            6–24 KB/s network. See the comment block above for details. */}
        <script dangerouslySetInnerHTML={{ __html: AUTH_FORM_BRIDGES }} />
      </head>
      <body
        suppressHydrationWarning
        className="antialiased relative overflow-x-hidden bg-background text-foreground"
      >
        {/* Ambient Background — subtle in light, rich in dark */}
        <div className="fixed inset-0 -z-10 pointer-events-none overflow-hidden bg-background">
          <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-sovereign-gold/5 blur-[160px] animate-pulse opacity-40 dark:opacity-30"></div>
          <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-sovereign-gold/3 blur-[140px] animate-pulse [animation-delay:2s] opacity-20 dark:opacity-20"></div>
        </div>

        {/* Grain Overlay — dark mode only */}
        <div className="hidden dark:block"><GrainOverlay /></div>

        <Analytics />
        {/* Client-side route guard — iframe preview auth (Bearer channel) */}
        <SovereignAuthGate />
        <SovereignProvider>
          <SystemHaltBanner />
          <Providers>
            <div className="flex min-h-screen flex-col">
              <Navbar />
              <main className="flex-1">
                <PageTransition>
                  {children}
                </PageTransition>
              </main>
              <Footer />
            </div>
            <SovereignConcierge />
            <RealtimeNotifications />
          </Providers>
          <WhatsAppButton variant="floating" />
        </SovereignProvider>
      </body>
    </html>
  );
}
