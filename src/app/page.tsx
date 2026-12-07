"use client";

import React, { useCallback, useEffect, useState } from "react";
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
import { SovereignSeal } from "@/shared/components/sovereign/sovereign-seal";
import {
  Loader2,
  LogIn,
  LogOut,
  Wallet,
  Gauge,
  ShieldCheck,
  Eye,
  EyeOff,
  AlertCircle,
  LayoutDashboard,
  ShoppingBag,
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
} from "lucide-react";
import { cn } from "@/lib/utils";

import type { CatalogProduct, SessionUser } from "@/views/types";
import { formatDZD } from "@/views/types";
import { CatalogView } from "@/views/catalog-view";
import { ProductDialog } from "@/views/product-dialog";
import { BookingsView } from "@/views/bookings-view";
import { WalletView } from "@/views/wallet-view";
import { NotificationsView } from "@/views/notifications-view";
import { DashboardView } from "@/views/dashboard-view";
import { BundlesView } from "@/views/bundles-view";
import { GuidesView } from "@/views/guides-view";
import { JusticeView } from "@/views/justice-view";
import { IdentityView } from "@/views/identity-view";
import { SystemView } from "@/views/system-view";
import { OracleChat } from "@/views/oracle-chat";
import { VendorsView } from "@/views/vendors-view";
import { PlansView } from "@/views/plans-view";
import { BlogView } from "@/views/blog-view";

type Tab =
  | "dashboard"
  | "catalog"
  | "bundles"
  | "bookings"
  | "guides"
  | "justice"
  | "identity"
  | "wallet"
  | "notifications"
  | "system"
  | "vendors"
  | "plans"
  | "blog";

const DEMO_ACCOUNTS = [
  { email: "user@standard.dz", password: "password123", label: "زبون — محفظة 45,250 دج" },
  { email: "admin@standard.dz", password: "admin123", label: "مدير النظام" },
];

const TABS: { id: Tab; label: string; icon: React.ElementType; needsAuth: boolean }[] = [
  { id: "dashboard", label: "لوحة الثقة", icon: LayoutDashboard, needsAuth: true },
  { id: "catalog", label: "الكتالوج", icon: ShoppingBag, needsAuth: false },
  { id: "bundles", label: "الباقات", icon: Package, needsAuth: false },
  { id: "vendors", label: "البائعون", icon: Store, needsAuth: false },
  { id: "bookings", label: "حجوزاتي", icon: CalendarDays, needsAuth: true },
  { id: "guides", label: "الدليل المحلي", icon: Compass, needsAuth: false },
  { id: "justice", label: "العدالة", icon: Scale, needsAuth: false },
  { id: "identity", label: "الهوية", icon: Fingerprint, needsAuth: false },
  { id: "wallet", label: "المحفظة", icon: Wallet, needsAuth: true },
  { id: "plans", label: "الاشتراكات", icon: Crown, needsAuth: false },
  { id: "notifications", label: "الإشعارات", icon: Bell, needsAuth: true },
  { id: "blog", label: "المجلة", icon: Newspaper, needsAuth: false },
  { id: "system", label: "نبض النظام", icon: Activity, needsAuth: false },
];

export default function Page() {
  const [session, setSession] = useState<SessionUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>("catalog");

  // Login dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  // Restore session on mount
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.user) {
          setSession(data.user);
          setTab("dashboard");
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setBooting(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const openLogin = useCallback(() => {
    setError(null);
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
      setTab("dashboard");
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

  // Wallet balance changed after booking
  const handleBookingCreated = useCallback((walletBalance: number) => {
    setSession((prev) => (prev ? { ...prev, walletBalance } : prev));
    setDataRefreshKey((k) => k + 1);
  }, []);

  if (booting) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-sovereign-black text-white">
        <Loader2 className="h-10 w-10 animate-spin text-sovereign-gold" />
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-white/40">
          STANDARD.Rent
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-sovereign-black text-white">
      {/* ── Nav Bar ─────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 border-b border-white/5 bg-sovereign-black/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <button
            onClick={() => setTab(session ? "dashboard" : "catalog")}
            className="flex items-center gap-3"
            aria-label="الصفحة الرئيسية STANDARD.Rent"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10">
              <ShieldCheck className="h-4 w-4 text-sovereign-gold" />
            </div>
            <div className="text-right leading-tight">
              <div className="text-sm font-black tracking-tight text-sovereign-gold">
                STANDARD.Rent
              </div>
              <div className="text-[9px] font-bold uppercase tracking-[0.25em] text-white/35">
                سيادة رقمية · الجزائر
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
            {TABS.map((t) => {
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
            {tab === "bookings" && <BookingsView refreshKey={dataRefreshKey} />}
            {tab === "guides" && <GuidesView />}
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
                <Hero onLogin={openLogin} onGoCatalog={() => setTab("catalog")} />
                <div className="mt-14 w-full max-w-5xl">
                  <CatalogView
                    onOpenProduct={setDialogProduct}
                    onToggleWishlist={toggleWishlist}
                    wishlistBusyId={wishlistBusyId}
                    wishlistPatch={wishlistPatch}
                  />
                </div>
              </>
            )}
            {tab === "bundles" && <BundlesView onRequireLogin={openLogin} />}
            {tab === "vendors" && <VendorsView />}
            {tab === "guides" && <GuidesView />}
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
        <p className="px-4 text-center text-[11px] font-bold tracking-wider text-white/35">
          STANDARD.Rent — بنية ثقة سيادية للتجارة الجزائرية · إيجار + بيع © 2025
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
              تسجيل الدخول
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-white/50">
              أدخل بيانات حسابك السيادي للوصول إلى لوحة الثقة والكتالوج والمحفظة
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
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

            {error && (
              <div
                role="alert"
                className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-right"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                <p className="text-xs font-bold leading-relaxed text-red-300">{error}</p>
              </div>
            )}

            <SovereignButton
              type="submit"
              variant="primary"
              size="md"
              isLoading={submitting}
              withShimmer
              className="w-full"
            >
              دخول
            </SovereignButton>

            {/* Demo accounts quick-fill */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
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
          </form>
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
      />

      {/* ── العرّاف — المستشار الذكي العائم ─────────────────── */}
      <OracleChat hint="جرب: «كيف أرفع درجة ثقتي؟» أو «ما فائدة الضمان؟»" />
    </div>
  );
}

/* ── Hero (logged out) ──────────────────────────────────────────── */

function Hero({ onLogin, onGoCatalog }: { onLogin: () => void; onGoCatalog: () => void }) {
  return (
    <div className="flex w-full max-w-3xl flex-col items-center gap-8 text-center">
      <SovereignSeal type="BALANCE_GOLD" refId="SR-DZ-001" size="md" />

      <div className="space-y-4">
        <h1 className="text-3xl font-black leading-tight tracking-tight sm:text-4xl">
          <span className="text-sovereign-gold">STANDARD.Rent</span>
          <span className="mx-2 text-white/20">·</span>
          <span className="text-white">ثقة سيادية للتجارة الجزائرية</span>
        </h1>
        <p className="mx-auto max-w-xl text-sm leading-relaxed text-white/50">
          منصة لإيجار وبيع الأزياء الراقية بضمان رقمي: 13 قسماً سيادياً بين يديك —
          كتالوج موثّق، باقات قيمة، بائعون معتمدون، دليل حرفيين محلي، ميثاق عدالة،
          توثيق هوية وتزكيات، محفظة واشتراكات ومجلة — تصفّحها جميعاً دون تسجيل.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <SovereignButton variant="primary" size="lg" withShimmer onClick={onLogin}>
          <LogIn className="h-5 w-5" />
          تسجيل الدخول
        </SovereignButton>
        <SovereignButton variant="secondary" size="lg" onClick={onGoCatalog}>
          <ShoppingBag className="h-5 w-5" />
          تصفّح الكتالوج
        </SovereignButton>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3">
        {[
          { icon: ShieldCheck, label: "حماية سيادية" },
          { icon: Gauge, label: "درجات ثقة موثقة" },
          { icon: Wallet, label: "محفظة مضمونة" },
          { icon: Scale, label: "ميثاق عدالة مستقل" },
          { icon: Fingerprint, label: "توثيق هوية وتزكيات" },
          { icon: Newspaper, label: "مجلة سيادية" },
        ].map((chip) => (
          <div
            key={chip.label}
            className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-5 py-2.5"
          >
            <chip.icon className="h-4 w-4 text-sovereign-gold" />
            <span className="text-[11px] font-bold text-white/60">{chip.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
