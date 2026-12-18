"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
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
import {
  Loader2,
  LogIn,
  LogOut,
  Wallet,
  ShieldCheck,
  Eye,
  EyeOff,
  AlertCircle,
  LayoutDashboard,
  ShoppingBag,
  ShoppingCart,
  CalendarDays,
  Bell,
  Package,
  Compass,
  Scale,
  Fingerprint,
  Activity,
  Store,
  Crown,
  Newspaper,
  FileText,
  HeartHandshake,
  Hammer,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";

import type { CatalogProduct, SessionUser } from "@/views/types";
import { formatDZD } from "@/views/types";
import { CatalogView } from "@/views/catalog-view";
/* ═══ P0: تحميل كسول للعروض ══════════════════════════════════════
 * العرض الافتراضي (الكتالوج) يبقى في المسار الحرج؛ كل ما عداه يُقسّم
 * إلى chunks تُجلب عند الطلب فقط — الحزمة الأولية كانت 6.2MB وهي التي
 * جعلت الشاشة «تبقى تحمل» على الشبكات البطيئة (43KB/s ≈ دقيقتان).
 * ═════════════════════════════════════════════════════════════ */
function ViewLoading() {
  return (
    <div className="flex w-full flex-col items-center justify-center gap-3 py-24">
      <Loader2 className="h-8 w-8 animate-spin text-sovereign-gold" />
      <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-white/40">
        جارٍ التحميل…
      </p>
    </div>
  );
}

const DashboardView = dynamic(
  () => import("@/views/dashboard-view").then((m) => m.DashboardView),
  { ssr: false, loading: ViewLoading }
);
const ProductDialog = dynamic(
  () => import("@/views/product-dialog").then((m) => m.ProductDialog),
  { ssr: false }
);
const BookingsView = dynamic(
  () => import("@/views/bookings-view").then((m) => m.BookingsView),
  { ssr: false, loading: ViewLoading }
);
const CartView = dynamic(
  () => import("@/views/cart-view").then((m) => m.CartView),
  { ssr: false, loading: ViewLoading }
);
const ContractsView = dynamic(
  () => import("@/views/contracts-view").then((m) => m.ContractsView),
  { ssr: false, loading: ViewLoading }
);
const WalletView = dynamic(
  () => import("@/views/wallet-view").then((m) => m.WalletView),
  { ssr: false, loading: ViewLoading }
);
const NotificationsView = dynamic(
  () => import("@/views/notifications-view").then((m) => m.NotificationsView),
  { ssr: false, loading: ViewLoading }
);
const BundlesView = dynamic(
  () => import("@/views/bundles-view").then((m) => m.BundlesView),
  { ssr: false, loading: ViewLoading }
);
const GuidesView = dynamic(
  () => import("@/views/guides-view").then((m) => m.GuidesView),
  { ssr: false, loading: ViewLoading }
);
const JusticeView = dynamic(
  () => import("@/views/justice-view").then((m) => m.JusticeView),
  { ssr: false, loading: ViewLoading }
);
const IdentityView = dynamic(
  () => import("@/views/identity-view").then((m) => m.IdentityView),
  { ssr: false, loading: ViewLoading }
);
const SystemView = dynamic(
  () => import("@/views/system-view").then((m) => m.SystemView),
  { ssr: false, loading: ViewLoading }
);
const OracleChat = dynamic(
  () => import("@/views/oracle-chat").then((m) => m.OracleChat),
  { ssr: false }
);
const VendorsView = dynamic(
  () => import("@/views/vendors-view").then((m) => m.VendorsView),
  { ssr: false, loading: ViewLoading }
);
const PlansView = dynamic(
  () => import("@/views/plans-view").then((m) => m.PlansView),
  { ssr: false, loading: ViewLoading }
);
const BlogView = dynamic(
  () => import("@/views/blog-view").then((m) => m.BlogView),
  { ssr: false, loading: ViewLoading }
);

const VendorView = dynamic(
  () => import("@/views/vendor-view").then((m) => m.VendorView),
  { ssr: false, loading: ViewLoading }
);

/* ═══ جسر الإكمال: ميزات القديم المعادة (1-a..1-f) ══════════════
 * الخلاصة الاجتماعية، الحرفيون، الخدمات، صفحات CMS، التواصل،
 * الدخول بالهاتف/غوغل — كلها كسول التحميل كال rest.
 * ═════════════════════════════════════════════════════════════ */
const SocialView = dynamic(
  () => import("@/views/social-view").then((m) => m.SocialView),
  { ssr: false, loading: ViewLoading }
);
const ArtisansView = dynamic(
  () => import("@/views/artisans-view").then((m) => m.ArtisansView),
  { ssr: false, loading: ViewLoading }
);
const ServicesView = dynamic(
  () => import("@/views/services-view").then((m) => m.ServicesView),
  { ssr: false, loading: ViewLoading }
);
const CmsPageView = dynamic(
  () => import("@/views/cms-view").then((m) => m.CmsPageView),
  { ssr: false, loading: ViewLoading }
);
const ContactForm = dynamic(
  () => import("@/views/contact-view").then((m) => m.ContactForm),
  { ssr: false }
);
const PhoneAuthForm = dynamic(
  () => import("@/views/auth-phone-form").then((m) => m.PhoneAuthForm),
  { ssr: false }
);
const GoogleAuthButton = dynamic(
  () => import("@/views/auth-phone-form").then((m) => m.GoogleAuthButton),
  { ssr: false }
);
const CatalogHero = dynamic(
  () => import("@/views/catalog-hero").then((m) => m.CatalogHero),
  { ssr: false }
);
const CustomerReviewsStrip = dynamic(
  () => import("@/views/customer-reviews").then((m) => m.CustomerReviewsStrip),
  { ssr: false }
);
const CtaSection = dynamic(
  () => import("@/views/cta-section").then((m) => m.CtaSection),
  { ssr: false }
);

type Tab =
  | "dashboard"
  | "catalog"
  | "cart"
  | "bundles"
  | "bookings"
  | "contracts"
  | "guides"
  | "justice"
  | "identity"
  | "wallet"
  | "notifications"
  | "system"
  | "vendors"
  | "plans"
  | "blog"
  | "vendor"
  | "artisans"
  | "services"
  | "social"
  | "cms";

const DEMO_ACCOUNTS = [
  { email: "user@standard.dz", password: "password123", label: "زبون — حساب تجريبي" },
  { email: "vendor@standard.dz", password: "password123", label: "بائع/كاشير — متجر دار القصر" },
  { email: "admin@standard.dz", password: "password123", label: "مدير النظام" },
];

const TABS: {
  id: Tab;
  label: string;
  icon: React.ElementType;
  needsAuth: boolean;
  /** الأدوار التي ترى هذا التبويب (undefined = الكل) */
  roles?: string[];
}[] = [
  { id: "vendor", label: "لوحة البائع", icon: Store, needsAuth: true, roles: ["vendor", "admin"] },
  { id: "dashboard", label: "لوحة الثقة", icon: LayoutDashboard, needsAuth: true, roles: ["customer", "admin"] },
  { id: "catalog", label: "الكتالوج", icon: ShoppingBag, needsAuth: false },
  { id: "cart", label: "السلة", icon: ShoppingCart, needsAuth: true, roles: ["customer", "admin"] },
  { id: "bundles", label: "الباقات", icon: Package, needsAuth: false },
  { id: "vendors", label: "البائعون", icon: Store, needsAuth: false },
  { id: "bookings", label: "حجوزاتي", icon: CalendarDays, needsAuth: true, roles: ["customer", "admin"] },
  { id: "contracts", label: "عقودي", icon: FileText, needsAuth: true },
  { id: "guides", label: "الدليل المحلي", icon: Compass, needsAuth: false },
  { id: "artisans", label: "الحرفيون", icon: Hammer, needsAuth: false },
  { id: "services", label: "الخدمات", icon: Sparkles, needsAuth: false },
  { id: "social", label: "الخلاصة", icon: HeartHandshake, needsAuth: false },
  { id: "justice", label: "العدالة", icon: Scale, needsAuth: false },
  { id: "identity", label: "الهوية", icon: Fingerprint, needsAuth: false },
  { id: "wallet", label: "المحفظة", icon: Wallet, needsAuth: true, roles: ["customer", "admin"] },
  { id: "plans", label: "الاشتراكات", icon: Crown, needsAuth: false },
  { id: "notifications", label: "الإشعارات", icon: Bell, needsAuth: true, roles: ["customer", "admin"] },
  { id: "blog", label: "المجلة", icon: Newspaper, needsAuth: false },
  { id: "system", label: "نبض النظام", icon: Activity, needsAuth: false },
];

/** صفحات CMS المتاحة من الفوتر (1-d) — تُعرض داخل تبويب مخفي "cms" */
const CMS_LINKS = [
  { slug: "about", label: "من نحن" },
  { slug: "faq", label: "الأسئلة الشائعة" },
  { slug: "terms", label: "الشروط والأحكام" },
  { slug: "privacy", label: "سياسة الخصوصية" },
];

/** التبويب الافتتاحي بعد تسجيل الدخول حسب الدور */
const homeTabFor = (role: string): Tab =>
  role === "vendor" ? "vendor" : "dashboard";

export default function Page() {
  const [session, setSession] = useState<SessionUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>("catalog");

  // Login dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [cmsSlug, setCmsSlug] = useState<string>("about");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  // Register mode state — حوار الدخول نفسه يتبدّل بين دخول وإنشاء حساب
  // (7-a) ووضع ثالث: نسيت كلمة المرور (forgot) بخطوتين — طلب الرمز ثم تعيين كلمة جديدة
  const [authMode, setAuthMode] = useState<"login" | "register" | "forgot" | "phone">("login");
  const [regFirstName, setRegFirstName] = useState("");
  const [regLastName, setRegLastName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");

  // Forgot-password flow state — (7-a) حالة حوار خالصة في المتصفح
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotToken, setForgotToken] = useState<string | null>(null);
  const [forgotNewPassword, setForgotNewPassword] = useState("");
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  // Product dialog + wishlist
  const [dialogProduct, setDialogProduct] = useState<CatalogProduct | null>(null);
  const [wishlistBusyId, setWishlistBusyId] = useState<string | null>(null);
  const [wishlistPatch, setWishlistPatch] = useState<{
    productId: string;
    inWishlist: boolean;
    v: number;
  } | null>(null);

  // Cross-view refresh
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const [unread, setUnread] = useState(0);
  const [cartCount, setCartCount] = useState(0);

  // تحديث شارة السلة (خفيف — فقط الملخص) عند دخول/تحديث جلسة
  const refreshCartCount = useCallback(() => {
    if (!session) return;
    fetch("/api/bookings/cart")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => setCartCount(json?.summary?.count ?? 0))
      .catch(() => {});
  }, [session]);

  useEffect(() => {
    if (session) refreshCartCount();
  }, [session, refreshCartCount, dataRefreshKey]);

  // Restore session on mount — مع مهلة أمان 15 ثانية: إن تعلّق الطلب
  // (شبكة بطيئة أو انقطاع) نُنهي الإقلاع وندخل بوضع الزائر بدلاً من
  // شاشة تحميل أبدية — الكتالوج يعمل دون جلسة أصلاً.
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const giveUp = setTimeout(() => controller.abort(), 15000);
    fetch("/api/auth/session", { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.user) {
          setSession(data.user);
          setTab(homeTabFor(data.user.role));
        }
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(giveUp);
        if (alive) setBooting(false);
      });
    return () => {
      alive = false;
      controller.abort();
      clearTimeout(giveUp);
    };
  }, []);

  const openLogin = useCallback(() => {
    setError(null);
    setNotice(null);
    setDialogOpen(true);
  }, []);

  // React onSubmit — THE definitive pattern (no inline scripts, no navigation)
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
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
      setSession(data?.user ?? null);
      setDialogOpen(false);
      setPassword("");
      setTab(homeTabFor(data?.user?.role ?? "customer"));
      setDataRefreshKey((k) => k + 1);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore network errors on logout
    } finally {
      setSession(null);
      setLoggingOut(false);
      setTab("catalog");
      setDataRefreshKey((k) => k + 1);
    }
  };

  // إنشاء حساب — نفس مسار نجاح الدخول حرفياً (جلسة + تبويب الدار + تحديث)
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
      setSession(data?.user ?? null);
      setDialogOpen(false);
      setRegPassword("");
      setRegConfirmPassword("");
      setTab(homeTabFor(data?.user?.role ?? "customer"));
      setDataRefreshKey((k) => k + 1);
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  // الدخول بالهاتف (1-e): نجاح التحقّق = نفس مسار نجاح الدخول حرفياً
  const handlePhoneAuthed = useCallback((user: SessionUser) => {
    setSession(user);
    setDialogOpen(false);
    setTab(homeTabFor(user.role));
    setDataRefreshKey((k) => k + 1);
  }, []);

  // (7-a) الخطوة 1 — طلب رمز الاستعادة: POST /api/auth/forgot-password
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
        // وضع التطوير: الرمز يُعاد في الاستجابة بدل البريد
        setForgotToken(data.dev_token);
        setForgotStep(2);
        setNotice(data?.dev_note_ar ?? "تم توليد رمز الاستعادة");
      } else {
        // الإنتاج (أو غياب الحقل): الرمز أُرسل بالبريد — أعد إظهار رسالة عامة
        setNotice(data?.message ?? "إذا كان البريد مسجلاً سيصلك رمز إعادة التعيين");
      }
    } catch {
      setError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  // (7-a) الخطوة 2 — تعيين كلمة مرور جديدة: POST /api/auth/reset-password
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
      // نجاح: عودة إلى وضع الدخول مع تعبئة البريد وتنبيه عام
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

  // Wishlist toggle (works from catalog card or product dialog).
  // Updates patch state (catalog derives it) + open dialog product in the
  // event handler itself — no effects needed.
  const toggleWishlist = useCallback(
    async (p: CatalogProduct) => {
      if (!session) {
        openLogin();
        return;
      }
      setWishlistBusyId(p.id);
      try {
        const res = await fetch("/api/wishlist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId: p.id }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && typeof data?.inWishlist === "boolean") {
          setWishlistPatch({ productId: p.id, inWishlist: data.inWishlist, v: Date.now() });
          setDialogProduct((prev) =>
            prev && prev.id === p.id ? { ...prev, inWishlist: data.inWishlist } : prev
          );
        }
      } catch {
        // silent
      } finally {
        setWishlistBusyId(null);
      }
    },
    [session, openLogin]
  );

  // Wallet balance changed after booking/pay/refund
  const handleBookingCreated = useCallback((walletBalance: number) => {
    setSession((prev) => (prev ? { ...prev, walletBalance } : prev));
    setDataRefreshKey((k) => k + 1);
  }, []);

  // الانتقال إلى «حجوزاتي» بعد السداد من حوار المنتج
  const handleGoBookings = useCallback(() => {
    setDialogProduct(null);
    setTab("bookings");
    setDataRefreshKey((k) => k + 1);
  }, []);

  if (booting) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-sovereign-black text-white">
        <Loader2 className="h-10 w-10 animate-spin text-sovereign-gold" />
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-white/40">
          STANDARD
        </p>
        {/* تلميح CSS خالص — يظهر بعد 12 ثانية فقط إن استمر التحميل
            (يعمل حتى قبل اكتمال الـ hydration — لا يحتاج أي JavaScript) */}
        <p className="boot-hint max-w-xs px-6 text-center text-[11px] font-bold leading-relaxed text-white/35">
          جارٍ تنزيل التطبيق… على الشبكات البطيئة قد يستغرق ذلك دقيقة أو أكثر —
          أبقِ الصفحة مفتوحة، سيظهر المحتوى تلقائياً.
        </p>
        <noscript>
          <p className="px-6 text-center text-[11px] font-bold text-red-300">
            هذا التطبيق يتطلب تفعيل JavaScript في المتصفح.
          </p>
        </noscript>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-sovereign-black text-white">
      {/* ── Nav Bar (z-[80]: يبقى حيًّا فوق كل الحوارات z-50/60/70؛ التوست z-[100] وحده أعلى) ── */}
      <header className="sticky top-0 z-[80] border-b border-white/5 bg-sovereign-black/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <button
            onClick={() => setTab(session ? "dashboard" : "catalog")}
            className="flex items-center gap-3"
            aria-label="الصفحة الرئيسية STANDARD"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10">
              <ShieldCheck className="h-4 w-4 text-sovereign-gold" />
            </div>
            <div className="text-right leading-tight">
              <div className="text-sm font-black tracking-tight text-sovereign-gold">
                STANDARD
              </div>
              <div className="text-[9px] font-bold uppercase tracking-[0.25em] text-white/35">
                هنا الأصول بضمان رقمي
              </div>
            </div>
          </button>

          {session ? (
            <div className="flex items-center gap-3">
              <span
                className={cn(
                  "hidden items-center gap-2 text-xs font-bold text-white/60 md:flex"
                )}
              >
                <Wallet className="h-3.5 w-3.5 text-sovereign-gold/70" />
                {formatDZD(session.walletBalance)}
              </span>
              <span className="hidden text-xs font-bold text-white/60 sm:inline">
                {session.username || session.firstName || session.email}
              </span>
              <SovereignButton
                variant="secondary"
                size="sm"
                onClick={handleLogout}
                disabled={loggingOut}
                aria-label="تسجيل الخروج"
              >
                {loggingOut ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogOut className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">خروج</span>
              </SovereignButton>
            </div>
          ) : (
            <SovereignButton
              variant="primary"
              size="sm"
              onClick={openLogin}
              aria-label="فتح نموذج تسجيل الدخول"
            >
              <LogIn className="h-4 w-4" />
              تسجيل الدخول
            </SovereignButton>
          )}
        </div>

        {/* ── Tab navigation (horizontal scroll on mobile) ────── */}
        <nav
          aria-label="أقسام التطبيق"
          className="mx-auto max-w-5xl overflow-x-auto px-4 sm:px-6"
        >
          <div className="flex min-h-12 items-center gap-1">
            {TABS.filter(
              (t) =>
                !t.roles ||
                !session ||
                t.roles.includes(session.role)
            ).map((t) => {
              const enabled = !t.needsAuth || !!session;
              const isActive = tab === t.id && enabled;
              return (
                <button
                  key={t.id}
                  onClick={() => enabled && setTab(t.id)}
                  disabled={!enabled}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-12 shrink-0 items-center gap-2 rounded-t-2xl px-4 text-[11px] font-black transition",
                    isActive
                      ? "text-sovereign-gold"
                      : enabled
                        ? "text-white/45 hover:text-white/80"
                        : "cursor-not-allowed text-white/20"
                  )}
                >
                  <t.icon className="h-4 w-4" />
                  {t.label}
                  {t.id === "cart" && cartCount > 0 && session && (
                    <span className="absolute -top-1 left-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-sovereign-gold px-1 text-[10px] font-black text-sovereign-black">
                      {cartCount}
                    </span>
                  )}
                  {t.id === "notifications" && unread > 0 && session && (
                    <span className="absolute -top-1 left-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-black text-white">
                      {unread}
                    </span>
                  )}
                  {isActive && (
                    <span className="absolute bottom-0 right-3 left-3 h-0.5 rounded-full bg-sovereign-gold" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* ── Main ─────────────────────────────────────────────── */}
      <main className="flex flex-1 flex-col items-center px-4 py-8 sm:py-12">
        {session ? (
          <>
            {tab === "vendor" && (
              <VendorView session={session} refreshKey={dataRefreshKey} />
            )}
            {tab === "dashboard" && (
              <DashboardView
                user={session}
                onGoCatalog={() => setTab("catalog")}
                onGoWallet={() => setTab("wallet")}
              />
            )}
            {tab === "catalog" && (
              <CatalogView
                onOpenProduct={setDialogProduct}
                onToggleWishlist={toggleWishlist}
                wishlistBusyId={wishlistBusyId}
                wishlistPatch={wishlistPatch}
              />
            )}
            {tab === "bundles" && <BundlesView onRequireLogin={openLogin} />}
            {tab === "vendors" && <VendorsView />}
            {tab === "bookings" && (
              <BookingsView
                refreshKey={dataRefreshKey}
                user={session}
                onGoContracts={() => setTab("contracts")}
                onBalanceChange={(bal) =>
                  setSession((prev) => (prev ? { ...prev, walletBalance: bal } : prev))
                }
                onRequireRefresh={() => setDataRefreshKey((k) => k + 1)}
              />
            )}
            {tab === "cart" && (
              <CartView
                refreshKey={dataRefreshKey}
                onGoBookings={() => {
                  setTab("bookings");
                  setDataRefreshKey((k) => k + 1);
                }}
                onCartCountChange={setCartCount}
              />
            )}
            {tab === "contracts" && (
              <ContractsView
                refreshKey={dataRefreshKey}
                onGoBookings={() => setTab("bookings")}
              />
            )}
            {tab === "guides" && <GuidesView />}
            {tab === "artisans" && <ArtisansView />}
            {tab === "services" && <ServicesView />}
            {tab === "social" && <SocialView />}
            {tab === "cms" && <CmsPageView key={cmsSlug} slug={cmsSlug} />}
            {tab === "justice" && (
              <JusticeView
                session={session}
                refreshKey={dataRefreshKey}
                onRequireLogin={openLogin}
                onDisputeCreated={() => setDataRefreshKey((k) => k + 1)}
              />
            )}
            {tab === "identity" && (
              <IdentityView
                session={session}
                onRequireLogin={openLogin}
                onTrustChanged={() => setDataRefreshKey((k) => k + 1)}
              />
            )}
            {tab === "wallet" && (
              <WalletView
                refreshKey={dataRefreshKey}
                onLoaded={(bal) =>
                  setSession((prev) => (prev ? { ...prev, walletBalance: bal } : prev))
                }
              />
            )}
            {tab === "plans" && (
              <PlansView session={session} onRequireLogin={openLogin} />
            )}
            {tab === "notifications" && (
              <NotificationsView
                refreshKey={dataRefreshKey}
                onUnreadChange={setUnread}
              />
            )}
            {tab === "blog" && <BlogView />}
            {tab === "system" && <SystemView refreshKey={dataRefreshKey} />}
          </>
        ) : (
          <>
            {tab === "catalog" && (
              <>
                <CatalogHero
                  onBrowse={() =>
                    document
                      .getElementById("sr-catalog")
                      ?.scrollIntoView({ behavior: "smooth" })
                  }
                />
                <div id="sr-catalog" className="mt-14 w-full max-w-5xl">
                  <CatalogView
                    onOpenProduct={setDialogProduct}
                    onToggleWishlist={toggleWishlist}
                    wishlistBusyId={wishlistBusyId}
                    wishlistPatch={wishlistPatch}
                  />
                </div>
                <div className="mt-14 w-full max-w-5xl">
                  <CustomerReviewsStrip />
                </div>
                <div className="mt-14 w-full max-w-5xl">
                  <CtaSection onCta={openLogin} />
                </div>
              </>
            )}
            {tab === "bundles" && <BundlesView onRequireLogin={openLogin} />}
            {tab === "vendors" && <VendorsView />}
            {tab === "guides" && <GuidesView />}
            {tab === "artisans" && <ArtisansView />}
            {tab === "services" && <ServicesView />}
            {tab === "social" && <SocialView />}
            {tab === "cms" && <CmsPageView key={cmsSlug} slug={cmsSlug} />}
            {tab === "justice" && (
              <JusticeView
                session={null}
                refreshKey={dataRefreshKey}
                onRequireLogin={openLogin}
                onDisputeCreated={() => setDataRefreshKey((k) => k + 1)}
              />
            )}
            {tab === "identity" && (
              <IdentityView
                session={null}
                onRequireLogin={openLogin}
                onTrustChanged={() => setDataRefreshKey((k) => k + 1)}
              />
            )}
            {tab === "plans" && (
              <PlansView session={null} onRequireLogin={openLogin} />
            )}
            {tab === "blog" && <BlogView />}
            {tab === "system" && <SystemView refreshKey={dataRefreshKey} />}
          </>
        )}
      </main>

      {/* ── Footer (sticky bottom) ────────────────────────────── */}
      <footer className="mt-auto border-t border-white/5 py-6">
        <nav
          aria-label="موارد المنصة"
          className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-6 gap-y-1 px-4"
        >
          {CMS_LINKS.map((l) => (
            <button
              key={l.slug}
              onClick={() => {
                setCmsSlug(l.slug);
                setTab("cms");
              }}
              className="min-h-[44px] px-1 text-[11px] font-bold text-white/45 transition hover:text-sovereign-gold"
            >
              {l.label}
            </button>
          ))}
          <button
            onClick={() => setContactOpen(true)}
            className="min-h-[44px] px-1 text-[11px] font-bold text-white/45 transition hover:text-sovereign-gold"
          >
            تواصل معنا
          </button>
        </nav>
        <p className="mt-3 px-4 text-center text-[11px] font-bold tracking-wider text-white/35">
          STANDARD — هنا الأصول بضمان رقمي · كراء + بيع © 2025
        </p>
      </footer>

      {/* ── Login Dialog ─────────────────────────────────────── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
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
              <PhoneAuthForm onAuthed={handlePhoneAuthed} />
            </div>
          ) : (
          <form
            onSubmit={
              authMode === "login"
                ? handleSubmit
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
                  className="h-12 rounded-2xl border-white/10 bg-white/5 text-left text-sm text-white placeholder:text-white/25 pr-12 focus-visible:ring-sovereign-gold"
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

      {/* ── نموذج التواصل (1-d) ──────────────────────────────── */}
      <Dialog open={contactOpen} onOpenChange={setContactOpen}>
        <DialogContent
          dir="rtl"
          className="max-w-md rounded-[32px] border-sovereign-gold/20 bg-sovereign-obsidian/95 p-8 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl"
        >
          <DialogHeader className="text-right">
            <DialogTitle className="text-lg font-black tracking-tight text-sovereign-gold">
              تواصل معنا
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-white/50">
              أرسل رسالتك — تصل مباشرة إلى فريق الإدارة ونرد خلال يوم عمل واحد.
            </DialogDescription>
          </DialogHeader>
          <ContactForm />
        </DialogContent>
      </Dialog>

      {/* ── Product / booking dialog ───────────────────────────── */}
      <ProductDialog
        product={dialogProduct}
        user={session}
        onClose={() => setDialogProduct(null)}
        onRequireLogin={openLogin}
        onWishlistToggle={toggleWishlist}
        wishlistBusy={wishlistBusyId !== null && dialogProduct?.id === wishlistBusyId}
        onBookingCreated={handleBookingCreated}
        onGoBookings={handleGoBookings}
        onGoCart={() => {
          setDialogProduct(null);
          setTab("cart");
        }}
        onGoIdentity={() => {
          setDialogProduct(null);
          setTab("identity");
        }}
        onCartChange={refreshCartCount}
      />

      {/* ── العرّاف — المستشار الذكي العائم ─────────────────── */}
      <OracleChat hint="جرب: «كيف أرفع درجة ثقتي؟» أو «ما فائدة الضمان؟»" />
    </div>
  );
}

