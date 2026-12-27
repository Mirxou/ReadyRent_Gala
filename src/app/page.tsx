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
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { apiGet, apiSend } from "@/lib/api-client";
import { AuthDialog } from "@/views/auth-dialog";
import {
  AlertCircle,
  Loader2,
  LogIn,
  LogOut,
  Wallet,
  ShieldCheck,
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
// G2: مزامنة الرابط — مساعدات History نقية (قراءة/كتابة بعد التركيب فقط)
import { applySearchParams, currentSearchParam } from "@/lib/url-sync";

import type { CatalogProduct, SessionUser } from "@/views/types";
import { formatDZD } from "@/lib/dzd";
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
const DisputesView = dynamic(
  () => import("@/views/disputes-view").then((m) => m.DisputesView),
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
const CatalogHero = dynamic(
  () => import("@/views/sections/catalog-hero").then((m) => m.CatalogHero),
  { ssr: false }
);
const CustomerReviewsStrip = dynamic(
  () => import("@/views/sections/customer-reviews").then((m) => m.CustomerReviewsStrip),
  { ssr: false }
);
const CtaSection = dynamic(
  () => import("@/views/sections/cta-section").then((m) => m.CtaSection),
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

/** التبويبات المرئية للدور — مصدر الحقيقة الوحيد: التنقل والافتتاحي
 *  والعُرض تشتق جميعها من هذا المُسند الواحد فلا تنفترق أبداً. */
const visibleTabsFor = (role: string): readonly Tab[] =>
  TABS.filter((t) => !t.roles || t.roles.includes(role)).map((t) => t.id);

/** التبويب الافتتاحي: مفضل الدور إن كان مرئياً، وإلا أول مرئي فعلاً
 *  (staff: dashboard محجوب عنه → يهبط على نبض النظام). */
const homeTabFor = (role: string): Tab => {
  const visible = visibleTabsFor(role);
  const preferred: Tab = role === "vendor" ? "vendor" : "dashboard";
  if (visible.includes(preferred)) return preferred;
  return visible.includes("system") ? "system" : visible[0];
};

/* ═══ G2: التبويب الوافد من الرابط — الصلاحية قبل القبول ═══════════
 * ?tab=<> يُقبل فقط إن كان معرفاً (TABS + التبويب المخفي cms)
 * ومرئياً للدور/الضيف — وإلا يسقط نظيفاً إلى homeTabFor(session)
 * (الضيف: catalog). هذا هو الجانب الآمن من renderableTab نفسه. */
const isKnownTabId = (v: string): v is Tab =>
  TABS.some((t) => t.id === v) || v === "cms";

const canShowTab = (t: Tab, session: SessionUser | null): boolean => {
  if (t === "cms") return true; // مخفي من التنقل لكن قابل للعرض للجميع
  const def = TABS.find((x) => x.id === t);
  if (!def) return false;
  if (def.needsAuth && !session) return false;
  if (def.roles && session && !def.roles.includes(session.role)) return false;
  return true;
};

export default function Page() {
  const [session, setSession] = useState<SessionUser | null>(null);
  const [booting, setBooting] = useState(true);
  // إشعار عابر للقوقعة (فشل الإقلاع/المفضلة) — يختفي بعد 5 ثوانٍ
  const [shellNotice, setShellNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("catalog");

  // Login dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [cmsSlug, setCmsSlug] = useState<string>("about");
  const [loggingOut, setLoggingOut] = useState(false);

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

  /* ═══ مصدر حقيقة الرصيد الواحد (S1–S4) ════════════════════════════
   * الجلسة هي المالك الوحيد لـ walletBalance؛ كل عرض يخصم من المحفظة
   * (اشتراك/باقة/تأمين/إخراج سلة/سداد حجز) يُخبر الصدفة بالرصيد الجديد
   * من استجابة الخادم مباشرة أو عبر إعادة المزامنة الموثوقة — فتظل
   * شارة الترويسة وكل العروض الأخرى دقيقة فوراً بلا تنقّل بين التبويبات.
   * ═════════════════════════════════════════════════════════════ */
  /** تمرير الرصيد الجديد من استجابة إجراء مالي — هوية مستقرة دائماً */
  const handleBalanceChange = useCallback((balance: number) => {
    setSession((prev) => (prev ? { ...prev, walletBalance: balance } : prev));
  }, []);

  /** إعادة مزامنة موثوقة من الخادم — للأفعال التي لا تعيد الرصيد في جسمها */
  const refreshSessionWallet = useCallback(async () => {
    const r = await apiGet<{ walletBalance?: number }>("/api/wallet");
    if (r.ok && typeof r.data?.walletBalance === "number") {
      setSession((prev) => (prev ? { ...prev, walletBalance: r.data!.walletBalance! } : prev));
    }
  }, []);

  /** رفع مفتاح التحديث العام — كل العروض النشطة تعيد جلب بياناتها */
  const handleRequireRefresh = useCallback(() => {
    setDataRefreshKey((k) => k + 1);
  }, []);

  /** إكمال إخراج السلة (S4): مزامنة موثوقة للرصيد + رفع مفتاح التحديث */
  const handleCheckoutComplete = useCallback(() => {
    void refreshSessionWallet();
    setDataRefreshKey((k) => k + 1);
  }, [refreshSessionWallet]);

  // تحديث شارة السلة (خفيف — فقط الملخص) عند دخول/تحديث جلسة
  const refreshCartCount = useCallback(() => {
    if (!session) return;
    // apiGet لا يرمي أبداً (يعيد ok:false للشبكة) — لا إغلاق صامت هنا
    apiGet<{ summary?: { count?: number } }>("/api/bookings/cart")
      .then((r) => setCartCount(r.ok && r.data ? (r.data.summary?.count ?? 0) : 0));
  }, [session]);

  useEffect(() => {
    if (session) refreshCartCount();
  }, [session, refreshCartCount, dataRefreshKey]);

  /* ═══ نبض الإشعارات (S5/S6) ══════════════════════════════════════
   * الإشعارات من الخادم (مسح متأخر/تجديد/تحرير ضمان) تصل والمستخدم
   * جالس في أي تبويب — الشارة كانت تتجمد لأنها تُقرأ فقط داخل عرض
   * الإشعارات. نبض خفيف (عدّاد فقط، وضع visible) كل 45 ثانية + فوراً
   * عند أي تحديث بيانات — ويُلغى عند الخروج/الإخفاء/التفكيك.
   * ═════════════════════════════════════════════════════════════ */
  const refreshUnread = useCallback(() => {
    if (!session) return;
    apiGet<{ unread?: number }>("/api/notifications?count=1").then((r) => {
      if (r.ok) setUnread(r.data?.unread ?? 0);
    });
  }, [session]);

  useEffect(() => {
    // ملاحظة: بلا جلسة لا يُجدَّد العدّاد — التصفير يحدث في معالج
    // الخروج نفسه (حدث مستخدم، لا حالة متزامنة داخل مؤثر)
    if (!session) return;
    refreshUnread();
    const tick = () => {
      // الإيقاف المؤقت النظيف: تبويب مخفي = لا طلبات شبكة
      if (document.visibilityState !== "visible") return;
      refreshUnread();
    };
    const interval = setInterval(tick, 45000);
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshUnread();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [session, refreshUnread, dataRefreshKey]);

  useEffect(() => {
    if (!shellNotice) return;
    const t = setTimeout(() => setShellNotice(null), 5000);
    return () => clearTimeout(t);
  }, [shellNotice]);

  // Restore session on mount — مع مهلة أمان 15 ثانية: إن تعلّق الطلب
  // (شبكة بطيئة أو انقطاع) نُنهي الإقلاع وندخل بوضع الزائر بدلاً من
  // شاشة تحميل أبدية — الكتالوج يعمل دون جلسة أصلاً.
  // G2: بعد حلّ الجلسة يُطبّق ?tab= الوافد من الرابط (بصلاحياته):
  // محجوب/مجهول → homeTabFor(session) (الضيف: catalog). قراءته مرة
  // واحدة هنا على العميل — الصفحة الخادمية الأولية تحمل دائماً الحالة
  // الأولية catalog فلا hydration mismatch.
  useEffect(() => {
    let alive = true;
    const initialTabParam = currentSearchParam("tab");
    const initialTab = initialTabParam && isKnownTabId(initialTabParam) ? initialTabParam : null;
    const controller = new AbortController();
    const giveUp = setTimeout(() => controller.abort(), 15000);
    apiGet<{ user?: SessionUser }>("/api/auth/session", { signal: controller.signal })
      .then((r) => {
        if (!alive) return;
        // G2: صفحة CMS عميقة ?tab=cms&slug=<slug> — تُطبّق مع الإقلاع
        // (داخل الاستدعاء غير المتزامن، كتطبيق التبويب نفسه) للضيف والدخل معاً
        if (initialTab === "cms") {
          const slug = currentSearchParam("slug");
          if (slug) setCmsSlug(slug);
        }
        if (r.ok && r.data?.user) {
          const user = r.data.user;
          setSession(user);
          setTab(
            initialTab && canShowTab(initialTab, user)
              ? initialTab
              : homeTabFor(user.role)
          );
        } else {
          // ضيف (أو فشل شبكة→وضع الزائر الموثق): ?tab= العام فقط
          if (initialTab && canShowTab(initialTab, null)) setTab(initialTab);
          if (!r.ok) {
            // فشل شبكة/خادم ≠ «ضيف» — الصدق: إشعار عابر، والوضع الزائر
            // يبقى الخيار التوافري الموثق (الاستثناء في /api/auth/session)
            setShellNotice("تعذّر التحقق من الجلسة — تعمل بوضع الزائر مؤقتاً");
          }
        }
      })
      .catch(() => {
        // الإجهاض المتعمد (مهلة 15ث) — وضع الزائر الموثق، لا خطأ هنا
      })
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

  /* ═══ G2: الروابط العميقة — ?tab= و ?product= و ?slug= للـCMS ══════
   * مبدأ واحد: كل قراءة رابط داخل useEffect (بعد التركيب) — فلا
   * hydration mismatch. كل كتابة عبر History API بلا تحديث صفحة:
   *   • تبويب → push (زر الرجوع يعود للتبويب السابق طبيعياً)
   *   • حوار المنتج → replace (رابط قابل للمشاركة بلا ضجيج تاريخي)
   *   • إقلاع/خروج/دخول → replace (مزامنة الواقع دون تكديس تاريخ)
   * popstate يوحّد الاتجاهين: الرجوع/التقدم يعيد التبويب/الحوار/الصفحة
   * CMS من الرابط كما كانت لحظة إنشاء ذلك الإدخال التاريخي. */

  /** الانتقال بين التبويبات مع مزامنة ?tab= (push للمستخدم، replace للبرمجي). */
  const navigateTab = useCallback(
    (
      next: Tab,
      opts?: { mode?: "push" | "replace"; cmsSlug?: string; closeProduct?: boolean }
    ) => {
      setTab(next);
      const patch: Record<string, string | null> = { tab: next };
      if (next === "cms" && opts?.cmsSlug) patch.slug = opts.cmsSlug;
      if (next !== "cms") patch.slug = null; // مغادرة CMS → نظف المتعلق به
      if (opts?.closeProduct) patch.product = null;
      applySearchParams(patch, opts?.mode ?? "push");
      if (opts?.closeProduct) setDialogProduct(null);
    },
    []
  );

  /** فتح حوار منتج — مزامنة ?product= (replace: قابل للمشاركة فوراً). */
  const openProductDialog = useCallback((p: CatalogProduct) => {
    setDialogProduct(p);
    applySearchParams({ product: p.id }, "replace");
  }, []);

  /** إغلاق حوار المنتج — إزالة ?product= من الرابط (نظيف). */
  const closeProductDialog = useCallback(() => {
    setDialogProduct(null);
    applySearchParams({ product: null }, "replace");
  }, []);

  /** جلب منتج واحد للرابط العميق — GET /api/products/[id] (شبك الكتالوج نفسه).
   *  فشل/404 → لا حوار؛ الرابط يقود إلى الكتالوج الطبيعي بلا انهيار. */
  const fetchProductDeepLink = useCallback(async (pid: string) => {
    const r = await apiGet<{ product?: CatalogProduct }>(
      `/api/products/${encodeURIComponent(pid)}`
    );
    if (r.ok && r.data?.product) setDialogProduct(r.data.product);
  }, []);

  /** رابط ثابت الشكل (logo button) بلا تبعية كاملة للجلسة داخل useCallback. */
  const homeTarget: Tab = session ? homeTabFor(session.role) : "catalog";

  // G2: رابط عميق /?product=<id> — يُجلب عند الإقلاع ويعاد جسّه عند
  // تغيّر هوية الجلسة (دخول/خروج) ليصح inWishlist. هوية الجلسة (id)
  // فقط في التبعيات — تحديث الرصيد لا يعيد الجلب فيحفظ الحوار حالته.
  // الجلب بـ .then (مثل استعادة الجلسة) — الحالة تُضبط بعد اكتمال
  // الاستجابة لا أثناء تنفيذ التأثير. فشل/404 → لا حوار (كتالوج نظيف).
  const sessionId = session?.id;
  useEffect(() => {
    const pid = currentSearchParam("product");
    if (!pid) return;
    let alive = true;
    apiGet<{ product?: CatalogProduct }>(
      `/api/products/${encodeURIComponent(pid)}`
    ).then((r) => {
      if (alive && r.ok && r.data?.product) setDialogProduct(r.data.product);
    });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  // G2: الرجوع/التقدم في المتصفح يعيد الحالة من الرابط — التبويب
  // والحوار وصفحة CMS تتبع الإدخال التاريخي الحالي لا شيء آخر.
  useEffect(() => {
    const onPop = () => {
      const t = currentSearchParam("tab");
      if (t === null) {
        // الجذر بلا بارامتر — الافتراضي للدور/الضيف
        setTab(session ? homeTabFor(session.role) : "catalog");
      } else if (isKnownTabId(t)) {
        if (canShowTab(t, session)) setTab(t);
        else setTab(session ? homeTabFor(session.role) : "catalog");
      } else {
        setTab(session ? homeTabFor(session.role) : "catalog");
      }
      // الحوار يتبع الرابط في الاتجاهين: ?product حاضر → مفتوح (أو
      // استبدال منتج مختلف)؛ غائب → مغلق
      const pid = currentSearchParam("product");
      if (pid === null) setDialogProduct(null);
      else if (pid !== dialogProduct?.id) void fetchProductDeepLink(pid);
      // صفحة CMS من الرابط
      if (t === "cms") {
        const slug = currentSearchParam("slug");
        if (slug) setCmsSlug(slug);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [session, dialogProduct, fetchProductDeepLink]);

  const openLogin = useCallback(() => setDialogOpen(true), []);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await apiSend("/api/auth/logout", "POST");
    } catch {
      // ignore network errors on logout
    } finally {
      setSession(null);
      setUnread(0);
      setCartCount(0);
      setLoggingOut(false);
      // G2: الخروج إعادة تعيين — تبويب + رابط نظيف بلا ?tab (replace)
      setTab("catalog");
      applySearchParams({ tab: null, slug: null }, "replace");
      setDataRefreshKey((k) => k + 1);
    }
  };

  /** نجاح أي مسار مصادقة (بريد/هاتف/Google) — الجلسة + التبويب + التحديث مرة واحدة
   *  G2: التبويب الافتتاحي للدور يُطبّق على الرابط أيضاً (replace — مزامنة واقع). */
  const handleAuthenticated = useCallback((user: SessionUser) => {
    setSession(user);
    setDialogOpen(false);
    setTab(homeTabFor(user.role));
    applySearchParams({ tab: homeTabFor(user.role), slug: null }, "replace");
    setDataRefreshKey((k) => k + 1);
  }, []);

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
        const r = await apiSend<{ inWishlist?: boolean }>("/api/wishlist", "POST", {
          productId: p.id,
        });
        if (r.ok && typeof r.data?.inWishlist === "boolean") {
          setWishlistPatch({ productId: p.id, inWishlist: r.data.inWishlist, v: Date.now() });
          setDialogProduct((prev) =>
            prev && prev.id === p.id ? { ...prev, inWishlist: r.data!.inWishlist! } : prev
          );
        } else {
          setShellNotice(r.ok ? "استجابة المفضلة غير مكتملة" : r.error);
        }
      } catch {
        setShellNotice("تعذّر الاتصال بالخادم — حاول مجدداً");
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

  // الانتقال إلى «حجوزاتي» بعد السداد من حوار المنتج — إغلاق الحوار
  // وتنظيف ?product= في الرابط + push للتبويب (رجوع المتصفح يعود للكتالوج)
  const handleGoBookings = useCallback(() => {
    navigateTab("bookings", { closeProduct: true });
    setDataRefreshKey((k) => k + 1);
  }, [navigateTab]);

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

  // بوابة العرض الواحدة: تبويب صار محجوباً عن الدور (تغيّر دور/رابط عميق
  // غير مصرّح) يعود نظيفاً إلى homeTabFor(session) — لا يمكن عرض تبويب
  // يخفيه التنقل. G2: التبويب المخفي cms مسموح للجميع دائماً (صفحات
  // المحتوى من الفوتر/الرابط العميق تعمل للدخليين أيضاً — كانت تعمل
  // للضيوف فقط قبل هذه الجولة).
  const renderableTab: Tab =
    session && tab !== "cms" && !visibleTabsFor(session.role).includes(tab)
      ? homeTabFor(session.role)
      : tab;

  return (
    <div className="flex min-h-screen flex-col bg-sovereign-black text-white">
      {shellNotice && (
        <div
          role="status"
          className="fixed top-20 right-1/2 z-[90] flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-[11px] font-black text-amber-300 backdrop-blur"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          {shellNotice}
        </div>
      )}
      {/* ── Nav Bar (z-[80]: يبقى حيًّا فوق كل الحوارات z-50/60/70؛ التوست z-[100] وحده أعلى) ── */}
      <header className="sticky top-0 z-[80] border-b border-white/5 bg-sovereign-black/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <button
            onClick={() => navigateTab(homeTarget)}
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
                  onClick={() => enabled && navigateTab(t.id)}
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
        {/* ── مشهد التبويب — حالة واحدة: الضيف يستلم session=null عبر الـprops نفسها ── */}
        {renderableTab === "catalog" &&
          (session ? (
            <CatalogView
              onOpenProduct={openProductDialog}
              onToggleWishlist={toggleWishlist}
              wishlistBusyId={wishlistBusyId}
              wishlistPatch={wishlistPatch}
            />
          ) : (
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
                  onOpenProduct={openProductDialog}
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
          ))}
        {renderableTab === "vendor" && session && (
          <VendorView session={session} refreshKey={dataRefreshKey} />
        )}
        {renderableTab === "dashboard" && session && (
          <DashboardView
            user={session}
            onGoCatalog={() => navigateTab("catalog")}
            onGoWallet={() => navigateTab("wallet")}
          />
        )}
        {renderableTab === "bundles" && (
          <BundlesView
            refreshKey={dataRefreshKey}
            onRequireLogin={openLogin}
            onWalletChange={handleBalanceChange}
          />
        )}
        {renderableTab === "vendors" && <VendorsView />}
        {renderableTab === "bookings" && session && (
          <BookingsView
            refreshKey={dataRefreshKey}
            user={session}
            onGoContracts={() => navigateTab("contracts")}
            onBalanceChange={handleBalanceChange}
            onRequireRefresh={handleRequireRefresh}
          />
        )}
        {renderableTab === "cart" && session && (
          <CartView
            refreshKey={dataRefreshKey}
            onGoBookings={() => {
              navigateTab("bookings");
              setDataRefreshKey((k) => k + 1);
            }}
            onCartCountChange={setCartCount}
            onRequireRefresh={handleCheckoutComplete}
          />
        )}
        {renderableTab === "contracts" && session && (
          <ContractsView
            refreshKey={dataRefreshKey}
            onGoBookings={() => navigateTab("bookings")}
          />
        )}
        {renderableTab === "guides" && <GuidesView />}
        {renderableTab === "artisans" && <ArtisansView />}
        {renderableTab === "services" && (
          <ServicesView
            session={session}
            onRequireAuth={() => setDialogOpen(true)}
            onRequireRefresh={handleRequireRefresh}
          />
        )}
        {renderableTab === "social" && <SocialView />}
        {renderableTab === "cms" && <CmsPageView key={cmsSlug} slug={cmsSlug} />}
        {renderableTab === "justice" && (
          <DisputesView
            session={session}
            refreshKey={dataRefreshKey}
            onRequireLogin={openLogin}
            onDisputeCreated={() => setDataRefreshKey((k) => k + 1)}
          />
        )}
        {renderableTab === "identity" && (
          <IdentityView
            session={session}
            onRequireLogin={openLogin}
            onTrustChanged={() => setDataRefreshKey((k) => k + 1)}
          />
        )}
        {renderableTab === "wallet" && session && (
          <WalletView
            refreshKey={dataRefreshKey}
            onLoaded={handleBalanceChange}
          />
        )}
        {renderableTab === "plans" && (
          <PlansView
            session={session}
            refreshKey={dataRefreshKey}
            onRequireLogin={openLogin}
            onWalletChange={handleBalanceChange}
          />
        )}
        {renderableTab === "notifications" && session && (
          <NotificationsView
            refreshKey={dataRefreshKey}
            onUnreadChange={setUnread}
          />
        )}
        {renderableTab === "blog" && <BlogView />}
        {renderableTab === "system" && (
          <SystemView
            refreshKey={dataRefreshKey}
            session={session ? { id: session.id, role: session.role } : null}
          />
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
                navigateTab("cms", { cmsSlug: l.slug });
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

      {/* ── حوار المصادقة الموحّد (بريد/هاتف/Google) — views/auth-dialog ── */}
      <AuthDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onAuthenticated={handleAuthenticated}
      />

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
        onClose={closeProductDialog}
        onRequireLogin={openLogin}
        onWishlistToggle={toggleWishlist}
        wishlistBusy={wishlistBusyId !== null && dialogProduct?.id === wishlistBusyId}
        onBookingCreated={handleBookingCreated}
        onGoBookings={handleGoBookings}
        onGoCart={() => navigateTab("cart", { closeProduct: true })}
        onGoIdentity={() => navigateTab("identity", { closeProduct: true })}
        onCartChange={refreshCartCount}
      />

      {/* ── العرّاف — المستشار الذكي العائم ─────────────────── */}
      <OracleChat hint="جرب: «كيف أرفع درجة ثقتي؟» أو «ما فائدة الضمان؟»" />
    </div>
  );
}

