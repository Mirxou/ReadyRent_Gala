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
