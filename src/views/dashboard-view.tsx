"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Wallet as WalletIcon,
  Gauge,
  ShieldCheck,
  BadgeCheck,
  KeyRound,
  UserRound,
  Loader2,
  Heart,
  Star,
  PackageOpen,
} from "lucide-react";
import { IdentityShield } from "@/shared/components/sovereign/identity-shield";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { SovereignSeal } from "@/shared/components/sovereign/sovereign-seal";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SessionUser } from "./types";
import { formatDZD } from "./types";

const ROLE_LABELS: Record<string, string> = {
  customer: "زبون",
  vendor: "بائع",
  admin: "مدير",
  staff: "طاقم",
};

export function DashboardView({
  user,
  onGoCatalog,
  onGoWallet,
}: {
  user: SessionUser;
  onGoCatalog: () => void;
  onGoWallet: () => void;
}) {
  const displayName = user.firstName || user.username || user.email.split("@")[0];

  const stats = [
    {
      icon: WalletIcon,
      label: "رصيد المحفظة",
      value: formatDZD(user.walletBalance),
    },
    {
      icon: Gauge,
      label: "درجة الثقة",
      value: `${user.trustScore} / 100`,
    },
    {
      icon: ShieldCheck,
      label: "الدور السيادي",
      value: ROLE_LABELS[user.role] ?? user.role,
    },
  ];

  return (
    <div className="flex w-full max-w-4xl flex-col items-center gap-8">
      <GlassPanel
        variant="obsidian"
        gradientBorder
        className="w-full rounded-[40px] border-sovereign-gold/25 bg-sovereign-obsidian/90"
      >
        <div className="flex flex-col items-center gap-8 py-4">
          <IdentityShield
            status={user.isVerified ? "verified" : "unverified"}
            trustScore={user.trustScore}
          />

          <div className="space-y-2 text-center">
            <h2 className="text-2xl font-black tracking-tight text-white">
              أهلاً بك، <span className="text-sovereign-gold">{displayName}</span>
            </h2>
            <p dir="ltr" className="text-xs font-mono text-white/40">
              {user.email}
            </p>
            {user.isVerified && (
              <p className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-sovereign-gold/80">
                <BadgeCheck className="h-3.5 w-3.5" />
                هوية موثّقة سيادياً
              </p>
            )}
          </div>

          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-3">
            {stats.map((stat) => (
              <button
                key={stat.label}
                onClick={stat.icon === WalletIcon ? onGoWallet : onGoCatalog}
                className="flex flex-col items-center gap-2 rounded-[24px] border border-white/10 bg-white/[0.03] p-5 text-center transition hover:border-sovereign-gold/40"
              >
                <stat.icon className="h-5 w-5 text-sovereign-gold" />
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                  {stat.label}
                </span>
                <span className="text-lg font-black text-white">{stat.value}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-8">
            <SovereignSeal
              type="SHIELD_SILVER"
              refId={user.id.slice(0, 8).toUpperCase()}
              size="sm"
              animate={false}
            />
            <div className="space-y-3 text-center sm:text-right">
              <p className="max-w-[260px] text-[11px] leading-relaxed text-white/40">
                جلستك محمية بختم سيادي عبر كوكي مشفّر (HttpOnly) صالح لمدة 7 أيام
                — لا حاجة لإعادة الدخول في كل زيارة.
              </p>
              <div className="flex justify-center gap-3 sm:justify-start">
                <SovereignButton variant="secondary" size="sm" onClick={onGoCatalog}>
                  تصفّح الكتالوج
                </SovereignButton>
                <SovereignButton variant="ghost" size="sm" onClick={onGoWallet}>
                  محفظتي
                </SovereignButton>
              </div>
            </div>
          </div>
        </div>
      </GlassPanel>

      {/* ── حسابي — منقول من لوحة الإعدادات القديمة (مهمة 7-a) ── */}
      <AccountSection user={user} />

      {/* ── سجل الأماني — آخر جسر ترحيل من القديم (2-b) ── */}
      <WishlistSection onGoCatalog={onGoCatalog} />
    </div>
  );
}

/* ══ سجل الأماني: القطع التي أعجبتك من الكتالوج ══
 * المرجع القديم: /panel/wishlist — نفس البيانات (صورة، سعر، توافر)
 * لكن عبر GET /api/wishlist الموسّط (ids + products) دون مسار جديد.
 */
interface WishProduct {
  id: string;
  name: string;
  pricePerDay: number;
  image: string | null;
  isAvailable: boolean;
  listingType: string;
  rating: number;
}

function WishlistSection({ onGoCatalog }: { onGoCatalog: () => void }) {
  const [items, setItems] = useState<WishProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/wishlist")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? "خطأ");
        setItems(Array.isArray(data?.products) ? data.products : []);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل قائمة الأماني — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (p: WishProduct) => {
    setRemovingId(p.id);
    try {
      const res = await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: p.id }),
      });
      if (res.ok) {
        setItems((list) => list.filter((x) => x.id !== p.id));
      }
    } catch {
      /* صامت — القائمة تُعاد تحميلها عند التحديث */
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <GlassPanel
      variant="obsidian"
      className="w-full rounded-[32px] border-white/10 bg-sovereign-obsidian/60 p-6"
    >
      <div className="space-y-5">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <Heart className="h-4 w-4 text-sovereign-gold" />
          سجل الأماني
          <span className="rounded-full bg-white/10 px-3 py-0.5 text-[10px] font-bold text-white/60">
            {items.length}
          </span>
        </h3>

        {loading && (
          <div className="flex items-center justify-center gap-3 py-8">
            <Loader2 className="h-5 w-5 animate-spin text-sovereign-gold" />
            <span className="text-[11px] font-bold text-white/40">جارٍ جلب الأماني…</span>
          </div>
        )}

        {error && !loading && (
          <p
            role="alert"
            className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-[11px] font-bold text-red-300"
          >
            {error}
          </p>
        )}

        {!loading && !error && items.length === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-[24px] border border-white/10 bg-white/[0.02] p-8 text-center">
            <Heart className="h-8 w-8 text-sovereign-gold/40" />
            <p className="text-xs font-bold text-white/60">قائمة الأماني فارغة</p>
            <p className="max-w-xs text-[11px] leading-relaxed text-white/40">
              اضغط على رمز القلب في أي بطاقة بالكتالوج لتُضاف القطعة هنا — تتبّع توافرها وسعرها دائماً.
            </p>
            <SovereignButton variant="secondary" size="sm" onClick={onGoCatalog}>
              تصفّح الكتالوج
            </SovereignButton>
          </div>
        )}

        {!loading && items.length > 0 && (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 max-h-96 overflow-y-auto pb-1">
            {items.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-3 rounded-[20px] border border-white/10 bg-white/[0.02] p-3 transition hover:border-sovereign-gold/30"
              >
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-white/5">
                  {p.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.image}
                      alt={p.name}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <PackageOpen className="h-5 w-5 text-white/20" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate text-xs font-black text-white">{p.name}</p>
                  <p className="text-[11px] font-black text-sovereign-gold">
                    {formatDZD(p.pricePerDay)}
                    <span className="text-white/35"> / يوم</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <span
                      className={
                        p.isAvailable
                          ? "rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-black text-emerald-300"
                          : "rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[9px] font-black text-amber-300"
                      }
                    >
                      {p.isAvailable ? "متوفرة الآن" : "مشغولة مؤقتاً"}
                    </span>
                    {p.rating > 0 && (
                      <span className="flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[9px] font-black text-white/55">
                        <Star className="h-2.5 w-2.5 text-sovereign-gold" />
                        {p.rating.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  onClick={() => remove(p)}
                  disabled={removingId === p.id}
                  aria-label={`إزالة ${p.name} من الأماني`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 text-white/40 transition hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
                >
                  {removingId === p.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Heart className="h-4 w-4 fill-current" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </GlassPanel>
  );
}

/* ══ بطاقة الحساب: بيانات الملف الشخصي + تغيير كلمة المرور ══ */
function AccountSection({ user }: { user: SessionUser }) {
  // ── نموذج الملف الشخصي (PUT /api/auth/profile) ──
  const [firstName, setFirstName] = useState(user.firstName ?? "");
  const [lastName, setLastName] = useState(user.lastName ?? "");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState(user.username ?? "");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileFlash, setProfileFlash] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // ── نموذج كلمة المرور (POST /api/auth/change-password) ──
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwFlash, setPwFlash] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  // تعبئة الهاتف من الملف الشخصي الكامل (غير موجود في خاصية الجلسة)
  useEffect(() => {
    fetch("/api/auth/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => {
        if (p?.phone) setPhone(p.phone);
      })
      .catch(() => {});
  }, []);

  const saveProfile = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setProfileBusy(true);
    setProfileError(null);
    setProfileFlash(null);
    try {
      const res = await fetch("/api/auth/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, phone, username }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setProfileError(data?.error ?? "تعذّر حفظ البيانات — حاول مجدداً");
        return;
      }
      // تحديث الحقول من استجابة الخادم (تحديث محلي بعد الحفظ)
      setFirstName(data?.firstName ?? "");
      setLastName(data?.lastName ?? "");
      setPhone(data?.phone ?? "");
      setUsername(data?.username ?? "");
      setProfileFlash("تم حفظ البيانات بنجاح");
    } catch {
      setProfileError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setProfileBusy(false);
    }
  };

  const changePassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPwError(null);
    setPwFlash(null);
    if (newPassword !== confirmPassword) {
      setPwError("كلمة المرور الجديدة وتأكيدها غير متطابقتين");
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setPwError(data?.error ?? "تعذّر تغيير كلمة المرور — حاول مجدداً");
        return;
      }
      setPwFlash(data?.message ?? "تم تغيير كلمة المرور بنجاح");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setPwError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setPwBusy(false);
    }
  };

  const fieldLabel =
    "text-[10px] font-black uppercase tracking-[0.15em] text-white/50";
  const fieldInput =
    "h-11 rounded-2xl border-white/10 bg-white/5 text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold";

  return (
    <GlassPanel
      variant="obsidian"
      className="w-full rounded-[32px] border-white/10 bg-sovereign-obsidian/60 p-6"
    >
      <div className="space-y-6">
        <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
          <UserRound className="h-4 w-4 text-sovereign-gold" />
          حسابي
        </h3>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* ── بطاقة بيانات الملف الشخصي ── */}
          <form
            onSubmit={saveProfile}
            className="space-y-4 rounded-[24px] border border-white/10 bg-white/[0.02] p-5"
            noValidate
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="acct-first-name" className={fieldLabel}>
                  الاسم الأول
                </Label>
                <Input
                  id="acct-first-name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="الاسم الأول"
                  className={fieldInput}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="acct-last-name" className={fieldLabel}>
                  الاسم الأخير
                </Label>
                <Input
                  id="acct-last-name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="الاسم الأخير"
                  className={fieldInput}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="acct-phone" className={fieldLabel}>
                  الهاتف
                </Label>
                <Input
                  id="acct-phone"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0770 000 000"
                  className={fieldInput}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="acct-username" className={fieldLabel}>
                  اسم المستخدم
                </Label>
                <Input
                  id="acct-username"
                  dir="ltr"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="3–30 حرفاً"
                  className={fieldInput}
                />
              </div>
            </div>

            {profileError && (
              <p
                role="alert"
                className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-[11px] font-bold text-red-300"
              >
                {profileError}
              </p>
            )}
            {profileFlash && (
              <p
                role="status"
                className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] font-bold text-emerald-300"
              >
                {profileFlash}
              </p>
            )}

            <SovereignButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={profileBusy}
              className="w-full"
            >
              {profileBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserRound className="h-4 w-4" />
              )}
              حفظ البيانات
            </SovereignButton>
          </form>

          {/* ── بطاقة تغيير كلمة المرور ── */}
          <form
            onSubmit={changePassword}
            className="space-y-4 rounded-[24px] border border-white/10 bg-white/[0.02] p-5"
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="acct-cur-pw" className={fieldLabel}>
                كلمة المرور الحالية
              </Label>
              <Input
                id="acct-cur-pw"
                type="password"
                dir="ltr"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className={fieldInput}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="acct-new-pw" className={fieldLabel}>
                كلمة المرور الجديدة
              </Label>
              <Input
                id="acct-new-pw"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8 أحرف على الأقل"
                className={fieldInput}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="acct-conf-pw" className={fieldLabel}>
                تأكيد كلمة المرور
              </Label>
              <Input
                id="acct-conf-pw"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className={fieldInput}
              />
            </div>

            {pwError && (
              <p
                role="alert"
                className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-[11px] font-bold text-red-300"
              >
                {pwError}
              </p>
            )}
            {pwFlash && (
              <p
                role="status"
                className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] font-bold text-emerald-300"
              >
                {pwFlash}
              </p>
            )}

            <SovereignButton
              type="submit"
              variant="secondary"
              size="sm"
              disabled={pwBusy}
              className="w-full"
            >
              {pwBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              تغيير كلمة المرور
            </SovereignButton>
          </form>
        </div>
      </div>
    </GlassPanel>
  );
}
