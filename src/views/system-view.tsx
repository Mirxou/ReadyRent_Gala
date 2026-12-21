"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  TrendingUp,
  Database,
  Globe,
  Users,
  ShoppingBag,
  CalendarDays,
  Scale,
  ShieldCheck,
  Building2,
  AlertCircle,
  History,
  Banknote,
  CheckCircle2,
  ClipboardList,
  Search,
  UserCog,
  BrainCircuit,
  MapPin,
  Star,
  Lock,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { isStaff } from "@/lib/roles";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { SovereignRadar } from "@/shared/components/sovereign/sovereign-radar";
import type { AuditEntry, RevenueEntry, SystemStats } from "./types";
import { ESCROW_LABELS_AR as ESCROW_LABELS, BOOKING_STATUS_LABELS_AR as STATUS_LABELS } from "@/lib/status-labels";
import { formatDZD } from "@/lib/payments/dzd";
import { KybAdminQueue } from "./kyb-admin-queue";
import { PAYOUT_STATUS_LABELS_AR as PAYOUT_STATUS_LABELS, ROLE_LABELS_AR as ROLE_LABELS } from "@/lib/status-labels";

interface SystemData {
  stats: SystemStats;
  revenue: RevenueEntry[];
  audit: AuditEntry[];
}

const SOURCE_LABELS: Record<string, string> = {
  commission: "عمولة حجز",
  subscription: "اشتراك مميز",
  insurance: "تأمين سيادي",
};

/** نبض النظام: صحة المنصة + الإيرادات + سجل التدقيق. */
export function SystemView({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<SystemData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/system?audit=1")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
      })
      .catch((e) =>
        setError(e instanceof Error && e.message ? e.message : "تعذّر جسّ النبض — حاول مجدداً")
      )
      .finally(() => setLoading(false));
  }, [refreshKey]);

  const stats = data?.stats;

  // VICTORY-V2: حقول المال تصل للإدارة فقط (تقسيم H-1) — الزائر
  // بلا دفتر إيرادات، فاللوحة تُقفل بديل أن ينهار formatDZD على
  // قيمة غائبة (عطل اصطاده اختبار المتصفح — TypeError toLocaleString).
  const hasRevenue = typeof stats?.totalRevenue === "number";
  const revenueBySource =
    stats?.revenueBySource ?? { commission: 0, subscription: 0, insurance: 0 };

  const tiles = stats
    ? [
        { icon: Users, label: "الأعضاء", value: stats.users, hint: "أعضاء نشطون" },
        { icon: ShoppingBag, label: "المنتجات", value: stats.products, hint: "قطع موثّقة" },
        { icon: CalendarDays, label: "الحجوزات", value: stats.bookings, hint: "ميثاق مبرم" },
        { icon: Scale, label: "النزاعات", value: stats.disputes, hint: "ملفات عدالة" },
        { icon: ShieldCheck, label: "التزكيات", value: stats.vouches, hint: "ثقة مجتمعية" },
        { icon: Building2, label: "الفروع", value: stats.branches, hint: "فروع سيادية" },
      ]
    : [];

  return (
    <section aria-label="نبض النظام" className="w-full max-w-4xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Activity className="h-5 w-5 animate-pulse text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">نبض النظام</h2>
            <p className="text-[11px] font-bold text-white/40">
              صحة المنصة الحية والإيرادات وسجل التدقيق
            </p>
          </div>
        </div>
        <span className="flex items-center gap-2 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1.5 text-[10px] font-black text-green-400">
          <Globe className="h-3 w-3" />
          {stats?.uptimeLabel ?? "جارٍ الفحص..."}
        </span>
      </header>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {loading && (
        <div className="space-y-5">
          <Skeleton className="h-28 rounded-[28px] bg-white/5" />
          <Skeleton className="h-56 rounded-[32px] bg-white/5" />
        </div>
      )}

      {!loading && stats && (
        <>
          {/* بلاطات الإحصاء */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map((t) => (
              <div
                key={t.label}
                className="flex flex-col items-center gap-1.5 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 text-center"
              >
                <t.icon className="h-4 w-4 text-sovereign-gold" />
                <span className="text-xl font-black text-white">{t.value}</span>
                <span className="text-[10px] font-black text-white/40">{t.label}</span>
                <span className="text-[8px] font-bold text-white/25">{t.hint}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            {/* الرادار السيادي */}
            <GlassPanel
              variant="obsidian"
              gradientBorder
              className="flex flex-col items-center gap-4 rounded-[32px] p-6 lg:col-span-2"
            >
              <SovereignRadar className="w-full max-w-[240px]" />
              <p className="text-center text-[10px] font-black uppercase tracking-[0.25em] text-white/35">
                <Database className="ms-1 inline h-3 w-3" />
                عقد النزاهة الموزعة
              </p>
            </GlassPanel>

            {/* الإيرادات */}
            <GlassPanel
              variant="obsidian"
              gradientBorder
              className="rounded-[32px] p-6 lg:col-span-3"
            >
              {hasRevenue ? (
                <>
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-black text-white">
                      <TrendingUp className="h-4 w-4 text-sovereign-gold" />
                      دفتر الإيرادات السيادي
                    </h3>
                    <span className="text-sm font-black text-sovereign-gold">
                      {formatDZD(stats.totalRevenue)}
                    </span>
                  </div>

                  <div className="mb-5 grid grid-cols-3 gap-2 text-center">
                    {(
                      [
                        ["عمولات", revenueBySource.commission],
                        ["اشتراكات", revenueBySource.subscription],
                        ["تأمين", revenueBySource.insurance],
                      ] as const
                    ).map(([label, amount]) => (
                      <div
                        key={label}
                        className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
                      >
                        <p className="text-[9px] font-black uppercase tracking-[0.15em] text-white/35">
                          {label}
                        </p>
                        <p className="text-xs font-black text-white/85">
                          {formatDZD(amount)}
                        </p>
                      </div>
                    ))}
                  </div>

                  <ol className="max-h-56 space-y-2 overflow-y-auto pe-1">
                    {data?.revenue.map((r) => (
                      <li
                        key={r.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-2.5"
                      >
                        <div className="space-y-0.5 text-right">
                          <p className="text-[11px] font-black text-white/75">
                            {SOURCE_LABELS[r.source] ?? r.source}
                            {r.rate ? (
                              /* TAB-AUDIT F2: rate مخزَّن كنسبة مئوية أصلاً
                                 (10 = 10% — انظر booking-core commissionRate
                                 حيث serviceFee = rent * rate / 100) — كان
                                 العرض يضربها في 100 فتُظهر «1000%». */
                              <span className="text-white/30"> ({r.rate.toFixed(0)}%)</span>
                            ) : null}
                          </p>
                          <p dir="ltr" className="text-[9px] font-mono text-white/25">
                            {new Date(r.createdAt).toLocaleDateString("ar-DZ")}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-black text-sovereign-gold">
                          +{formatDZD(r.amount)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 py-8 text-center">
                  <Lock className="h-6 w-6 text-sovereign-gold/60" />
                  <p className="text-sm font-black text-white/75">دفتر الإيرادات مقفل</p>
                  <p className="max-w-xs text-[11px] font-bold leading-relaxed text-white/35">
                    الأرقام المالية حصرية لطبقة الإدارة السيادية — سجّل دخولك
                    كمشرف لعرض دفتر الإيرادات وسجل التدقيق الكامل.
                  </p>
                </div>
              )}
            </GlassPanel>
          </div>

          {/* سجل التدقيق */}
          <GlassPanel variant="obsidian" gradientBorder className="rounded-[32px] p-6">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-black text-white">
              <History className="h-4 w-4 text-sovereign-gold" />
              سجل التدقيق السيادي
            </h3>
            {data && data.audit.length > 0 ? (
              <ol className="max-h-64 space-y-2 overflow-y-auto pe-1">
                {data.audit.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-2.5"
                  >
                    <p className="text-[11px] font-bold text-white/70">{a.action}</p>
                    <p dir="ltr" className="shrink-0 text-[9px] font-mono text-white/25">
                      {new Date(a.createdAt).toLocaleString("ar-DZ")}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-center text-[11px] font-bold text-white/35">
                لا نشاط مُسجّل بعد في سجل التدقيق
              </p>
            )}
          </GlassPanel>
        </>
      )}

      {/* أقسام الإدارة — تُجلب فقط حين يسمح دور الجلسة الحالي */}
      <AdminSections refreshKey={refreshKey} />
    </section>
  );
}

/* ═══════════════════════════════════════════════════════════════
 * أقسام الإدارة (جسر 1-c): إحصاءات الحجوزات + جدول المستخدمين +
 * طابور طلبات السحب + سجل النشاط + طلبات الحجز. تُعرض للمدير/الطاقم
 * فقط — تُقرأ مالك الدور من /api/auth/session ثم تُجلب البيانات.
 * ═══════════════════════════════════════════════════════════════ */

interface AdminBookingStats {
  totalBookings: number;
  byStatus: Record<string, number>;
  completedRevenue: number;
  pendingRevenue: number;
  activeRevenue: number;
  escrowHeld: number;
  activeVendors: number;
  thisMonthBookings: number;
  lastMonthBookings: number;
  growthPercent: number;
}

interface AdminUserRow {
  id: string;
  email: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
  trustScore: number;
  walletBalance: number;
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
}

interface AdminPayoutRow {
  id: string;
  amount: number;
  method: string | null;
  methodLabel: string;
  accountName: string | null;
  accountNumber: string | null;
  status: string;
  createdAt: string;
  vendor: { id: string; name: string; nameAr: string | null } | null;
  requester: string;
}

interface AdminLogRow {
  id: string;
  userEmail: string;
  userName: string | null;
  action: string;
  target: string | null;
  description: string;
  ip: string;
  createdAt: string;
}

interface AdminBookingRow {
  id: string;
  renter: string;
  productName: string;
  totalPrice: number;
  status: string;
  statusAr: string;
  escrowStatus: string;
  createdAt: string;
}

/* ═══ واجهات التحليلات (جسر 7-c) — مطابقة لأشكال مسارات
 * /api/analytics/* بنسختها camelCase الخالية من المغلف ═══ */

interface AnalyticsDashboard {
  totalUsers: number;
  totalVendors: number;
  totalProducts: number;
  totalBookings: number;
  completedRevenue: number;
  pendingRevenue: number;
  activeRevenue: number;
  activeBookings: number;
  pendingBookings: number;
  completedBookings: number;
  activeProducts: number;
  thisMonthBookings: number;
  lastMonthBookings: number;
  growthPercent: number;
}

interface AnalyticsRevenuePoint {
  date: string;
  revenue: number;
  bookings: number;
}

interface AnalyticsTopProduct {
  id: string;
  nameAr: string;
  bookings: number;
  revenue: number;
  rating: number;
}

interface AnalyticsSalesCategory {
  categoryId: string;
  name: string;
  slug: string;
  revenue: number;
  bookings: number;
  revenuePercentage: number;
}

interface AnalyticsSalesReport {
  periodDays: number;
  startDate: string;
  endDate: string;
  totalRevenue: number;
  totalBookings: number;
  categories: AnalyticsSalesCategory[];
}


const STATUS_CHIPS: Record<string, string> = {
  pending: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  confirmed: "border-blue-500/20 bg-blue-500/10 text-blue-400",
  active: "border-emerald-500/20 bg-emerald-500/10 text-emerald-400",
  completed: "border-green-500/20 bg-green-500/10 text-green-400",
  cancelled: "border-red-500/20 bg-red-500/10 text-red-400",
};

const userDisplayName = (u: AdminUserRow) =>
  u.username || [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email;

function AdminSections({ refreshKey }: { refreshKey: number }) {
  const [me, setMe] = useState<{ id: string; role: string } | null | undefined>(
    undefined
  );
  const [stats, setStats] = useState<AdminBookingStats | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [payouts, setPayouts] = useState<AdminPayoutRow[]>([]);
  const [payoutsPending, setPayoutsPending] = useState({ count: 0, amount: 0 });
  const [logs, setLogs] = useState<AdminLogRow[]>([]);
  const [bookings, setBookings] = useState<AdminBookingRow[]>([]);
  const [adminLoading, setAdminLoading] = useState(true);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [usersVersion, setUsersVersion] = useState(0);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [payoutNotes, setPayoutNotes] = useState<Record<string, string>>({});
  const [payoutsVersion, setPayoutsVersion] = useState(0);
  const [busyPayoutId, setBusyPayoutId] = useState<string | null>(null);

  const isAdmin = me?.role === "admin";
  const allowed = isStaff(me?.role);

  // ── قراءة دور الجلسة (البوابة) ──
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((json) => {
        if (!alive) return;
        setMe(json?.user ? { id: json.user.id, role: json.user.role } : null);
      })
      .catch(() => {
        if (alive) setMe(null);
      });
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  // ── ترجمة البحث (تقليص الطلبات أثناء الكتابة) ──
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(queryInput), 400);
    return () => clearTimeout(t);
  }, [queryInput]);

  // ── جلب بيانات الإدارة — فقط حين يسمح الدور ──
  useEffect(() => {
    if (me === undefined || me === null) return;
    if (!isStaff(me.role)) return;

    let alive = true;
    // حدود غير متزامن أولاً (قاعدة set-state-in-effect): setState بعده
    // يعمل في microtask لا في المسار المتزامن للأثر
    const run = async () => {
      await Promise.resolve();
      if (!alive) return;
      setAdminLoading(true);
      const q = debouncedQuery.trim();
      const usersUrl = `/api/admin/users?q=${encodeURIComponent(q)}${
        roleFilter !== "all" ? `&role=${roleFilter}` : ""
      }`;

      Promise.all([
        fetch("/api/admin/bookings/stats"),
        fetch(usersUrl),
        fetch("/api/admin/payout-requests"),
        fetch("/api/admin/activity-logs"),
        fetch("/api/admin/bookings"),
      ])
        .then(async ([s, u, p, l, b]) => {
          if (!alive) return;
          if (!s.ok || !u.ok || !p.ok || !l.ok || !b.ok) {
            const worst = [s, u, p, l, b].find((r) => !r.ok)!;
            const j = await worst.json().catch(() => null);
            throw new Error(j?.error ?? "تعذّر تحميل نبض النظام");
          }
          const [sj, uj, pj, lj, bj] = await Promise.all([
            s.json(),
            u.json(),
            p.json(),
            l.json(),
            b.json(),
          ]);
          setStats(sj.stats ?? null);
          setUsers(uj.users ?? []);
          setUsersTotal(uj.total ?? 0);
          setPayouts(pj.requests ?? []);
          setPayoutsPending({
            count: pj.pendingCount ?? 0,
            amount: pj.pendingAmount ?? 0,
          });
          setLogs(lj.logs ?? []);
          setBookings(bj.bookings ?? []);
          setAdminError(null);
        })
        .catch((e) => {
          if (alive)
            setAdminError(
              e instanceof Error && e.message ? e.message : "تعذّر تحميل بيانات الإدارة — حاول مجدداً"
            );
        })
        .finally(() => {
          if (alive) setAdminLoading(false);
        });
    };
    void run();
    return () => {
      alive = false;
    };
  }, [me, refreshKey, usersVersion, payoutsVersion, debouncedQuery, roleFilter]);

  // ── تأكيدات عابرة تختفي بعد 4 ثوانٍ ──
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // ── PATCH مستخدم (دور/تنشيط) + تحديث + تأكيد عربي ──
  const patchUser = async (
    u: AdminUserRow,
    payload: Record<string, unknown>,
    describe: string
  ) => {
    setBusyUserId(u.id);
    setAdminError(null);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setAdminError(data?.error ?? "تعذّر تحديث المستخدم");
        return;
      }
      setNotice(describe);
      setUsersVersion((v) => v + 1);
    } catch {
      setAdminError("تعذّر الاتصال بالخادم");
    } finally {
      setBusyUserId(null);
    }
  };

  // ── إجراء طلب سحب (موافقة/رفض) وفق آلة الحالات ──
  const payoutAction = async (id: string, action: "approve" | "reject") => {
    const note = (payoutNotes[id] ?? "").trim();
    if (action === "reject" && note.length < 3) {
      setAdminError("سبب الرفض مطلوب — اكتبه في خانة الملاحظة بجانب الطلب أولاً");
      return;
    }
    setBusyPayoutId(id);
    setAdminError(null);
    try {
      const res = await fetch(`/api/admin/payout-requests/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setAdminError(data?.error ?? "تعذّر تنفيذ الإجراء");
        return;
      }
      setNotice(
        action === "approve"
          ? "تمت الموافقة على طلب السحب — أُخطر صاحبه"
          : "تم رفض طلب السحب — أُخطر صاحبه بالسبب"
      );
      setPayoutsVersion((v) => v + 1);
    } catch {
      setAdminError("تعذّر الاتصال بالخادم");
    } finally {
      setBusyPayoutId(null);
    }
  };

  if (me === undefined || me === null || !allowed) return null;

  const statTiles = stats
    ? [
        {
          icon: ClipboardList,
          label: "إجمالي الحجوزات",
          value: String(stats.totalBookings),
          hint: "كل الحالات",
        },
        {
          icon: CalendarDays,
          label: "قيد الانتظار",
          value: String(stats.byStatus.pending ?? 0),
          hint: "بانتظار التأكيد",
        },
        {
          icon: CheckCircle2,
          label: "مكتملة",
          value: String(stats.byStatus.completed ?? 0),
          hint: "مِيثاق مُنجَز",
        },
        {
          icon: Activity,
          label: "جارية الآن",
          value: String(
            (stats.byStatus.active ?? 0) + (stats.byStatus.confirmed ?? 0)
          ),
          hint: "مؤكّدة + نشطة",
        },
        {
          icon: Banknote,
          label: "إيراد المكتمل",
          value: formatDZD(stats.completedRevenue),
          hint: "مبالغ محصّلة",
        },
        {
          icon: ShieldCheck,
          label: "ضمان محتجز",
          value: formatDZD(stats.escrowHeld),
          hint: "أموال في الضمان",
        },
      ]
    : [];

  return (
    <>
      {/* فاصل أقسام الإدارة */}
      <header className="flex items-center justify-between gap-4 border-t border-white/5 pt-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <ShieldCheck className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">أقسام الإدارة</h2>
            <p className="text-[11px] font-bold text-white/40">
              {isAdmin
                ? "وصول كامل — الأدوار والحسابات وطلبات السحب"
                : "وصول الطاقم — عرض دون تعديل"}
            </p>
          </div>
        </div>
        {stats && (
          <span className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/50 sm:flex">
            <TrendingUp className="h-3 w-3 text-sovereign-gold" />
            هذا الشهر {stats.thisMonthBookings} · نمو {stats.growthPercent}%
          </span>
        )}
      </header>

      {adminError && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{adminError}</p>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-3 rounded-2xl border border-green-500/30 bg-green-500/10 p-4">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-green-400" />
          <p className="text-xs font-bold text-green-300">{notice}</p>
        </div>
      )}

      {adminLoading && (
        <div className="space-y-5">
          <Skeleton className="h-28 rounded-[28px] bg-white/5" />
          <Skeleton className="h-64 rounded-[32px] bg-white/5" />
        </div>
      )}

      {!adminLoading && stats && (
        <>
          {/* بطاقات إحصاء الحجوزات */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {statTiles.map((t) => (
              <div
                key={t.label}
                className="flex flex-col items-center gap-1.5 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 text-center"
              >
                <t.icon className="h-4 w-4 text-sovereign-gold" />
                <span className="text-base font-black text-white">{t.value}</span>
                <span className="text-[10px] font-black text-white/40">{t.label}</span>
                <span className="text-[8px] font-bold text-white/25">{t.hint}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                ["بائعون نشطون", String(stats.activeVendors)],
                ["إيراد معلّق", formatDZD(stats.pendingRevenue)],
                ["إيراد جارٍ", formatDZD(stats.activeRevenue)],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
              >
                <p className="text-[9px] font-black uppercase tracking-[0.15em] text-white/35">
                  {label}
                </p>
                <p className="text-xs font-black text-white/85">{value}</p>
              </div>
            ))}
          </div>
        </>
      )}

      {/* جدول المستخدمين */}
      {!adminLoading && (
        <GlassPanel variant="obsidian" gradientBorder className="rounded-[32px] p-6">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="flex items-center gap-2 text-sm font-black text-white">
              <UserCog className="h-4 w-4 text-sovereign-gold" />
              سجل المستخدمين
              <span className="text-[10px] font-bold text-white/35">
                ({usersTotal} حساباً)
              </span>
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
                <Input
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="بحث بالبريد أو الاسم…"
                  aria-label="بحث في المستخدمين"
                  className="h-10 w-56 rounded-2xl border-white/10 bg-white/5 pe-9 text-xs text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                />
              </div>
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger
                  aria-label="مرشّح الدور"
                  className="h-10 w-32 rounded-2xl border-white/10 bg-white/5 text-right text-xs text-white"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="all">كل الأدوار</SelectItem>
                  <SelectItem value="customer">زبون</SelectItem>
                  <SelectItem value="vendor">بائع</SelectItem>
                  <SelectItem value="admin">مدير</SelectItem>
                  <SelectItem value="staff">طاقم</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {users.length > 0 ? (
            <div className="max-h-96 overflow-y-auto rounded-2xl border border-white/10">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/10 hover:bg-transparent">
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      المستخدم
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      الدور
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      الثقة
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      المحفظة
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      نشط
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      الانضمام
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id} className="border-white/5 hover:bg-white/[0.02]">
                      <TableCell className="text-right">
                        <p className="text-[11px] font-black text-white/85">
                          {userDisplayName(u)}
                          {u.isVerified && (
                            <ShieldCheck className="ms-1 inline h-3 w-3 text-sovereign-gold/80" />
                          )}
                        </p>
                        <p dir="ltr" className="text-[9px] font-mono text-white/30">
                          {u.email}
                        </p>
                      </TableCell>
                      <TableCell className="text-right">
                        {isAdmin ? (
                          <Select
                            value={u.role}
                            onValueChange={(v) =>
                              patchUser(
                                u,
                                { role: v },
                                `تم تحديث دور ${userDisplayName(u)} إلى «${
                                  ROLE_LABELS[v] ?? v
                                }»`
                              )
                            }
                            disabled={busyUserId !== null || u.id === me?.id}
                          >
                            <SelectTrigger
                              aria-label={`دور ${userDisplayName(u)}`}
                              className="h-8 w-24 rounded-xl border-white/10 bg-white/5 text-right text-[10px] font-bold text-white"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent dir="rtl">
                              <SelectItem value="customer">زبون</SelectItem>
                              <SelectItem value="vendor">بائع</SelectItem>
                              <SelectItem value="admin">مدير</SelectItem>
                              <SelectItem value="staff">طاقم</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] font-black text-white/70">
                            {ROLE_LABELS[u.role] ?? u.role}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-[11px] font-black text-sovereign-gold">
                        {u.trustScore}
                      </TableCell>
                      <TableCell className="text-right text-[11px] font-bold text-white/75">
                        {formatDZD(u.walletBalance)}
                      </TableCell>
                      <TableCell className="text-right">
                        {isAdmin ? (
                          <Switch
                            checked={u.isActive}
                            onCheckedChange={(v) =>
                              patchUser(
                                u,
                                { isActive: v },
                                v
                                  ? `تم تنشيط حساب ${userDisplayName(u)}`
                                  : `تم تعطيل حساب ${userDisplayName(u)}`
                              )
                            }
                            disabled={busyUserId !== null || u.id === me?.id}
                            aria-label={`حالة نشاط ${userDisplayName(u)}`}
                          />
                        ) : (
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-1 text-[10px] font-black",
                              u.isActive
                                ? "border border-green-500/20 bg-green-500/10 text-green-400"
                                : "border border-red-500/20 bg-red-500/10 text-red-400"
                            )}
                          >
                            {u.isActive ? "نشط" : "معطّل"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell
                        dir="ltr"
                        className="text-right text-[9px] font-mono text-white/30"
                      >
                        {new Date(u.createdAt).toLocaleDateString("ar-DZ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-center text-[11px] font-bold text-white/35">
              لا نتائج مطابقة للبحث الحالي
            </p>
          )}
        </GlassPanel>
      )}

      {/* طابور طلبات السحب */}
      {!adminLoading && (
        <GlassPanel variant="obsidian" gradientBorder className="rounded-[32px] p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-sm font-black text-white">
              <Banknote className="h-4 w-4 text-sovereign-gold" />
              طابور طلبات السحب
            </h3>
            <span className="text-[10px] font-black text-white/40">
              {payoutsPending.count} معلّقاً · {formatDZD(payoutsPending.amount)}
            </span>
          </div>
          {payouts.length > 0 ? (
            <ol className="max-h-80 space-y-2 overflow-y-auto pe-1">
              {payouts.map((r) => (
                <li
                  key={r.id}
                  className="rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 text-right">
                      <p className="text-[11px] font-black text-white/85">
                        {r.vendor?.nameAr ?? r.vendor?.name ?? r.requester}
                      </p>
                      <p className="text-[9px] font-bold text-white/35">
                        {r.methodLabel}
                        {r.accountNumber ? ` · ${r.accountNumber}` : ""}
                        {r.accountName ? ` · ${r.accountName}` : ""}
                      </p>
                      <p dir="ltr" className="text-[9px] font-mono text-white/25">
                        {new Date(r.createdAt).toLocaleString("ar-DZ")}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <span className="text-xs font-black text-sovereign-gold">
                        {formatDZD(r.amount)}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[10px] font-black",
                          r.status === "pending"
                            ? "border-yellow-500/20 bg-yellow-500/10 text-yellow-400"
                            : r.status === "approved"
                              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                              : r.status === "paid"
                                ? "border-green-500/20 bg-green-500/10 text-green-400"
                                : "border-red-500/20 bg-red-500/10 text-red-400"
                        )}
                      >
                        {PAYOUT_STATUS_LABELS[r.status] ?? r.status}
                      </span>
                    </div>
                  </div>
                  {isAdmin && (r.status === "pending" || r.status === "approved") && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-white/5 pt-2.5">
                      <Input
                        value={payoutNotes[r.id] ?? ""}
                        onChange={(e) =>
                          setPayoutNotes((prev) => ({
                            ...prev,
                            [r.id]: e.target.value,
                          }))
                        }
                        placeholder="ملاحظة الإدارة — إلزامية عند الرفض"
                        aria-label="ملاحظة على طلب السحب"
                        className="h-9 min-w-40 flex-1 rounded-xl border-white/10 bg-white/5 text-[10px] text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
                      />
                      {r.status === "pending" && (
                        <SovereignButton
                          variant="secondary"
                          size="sm"
                          disabled={busyPayoutId !== null}
                          isLoading={busyPayoutId === r.id}
                          onClick={() => payoutAction(r.id, "approve")}
                        >
                          موافقة
                        </SovereignButton>
                      )}
                      <SovereignButton
                        variant="danger"
                        size="sm"
                        disabled={busyPayoutId !== null}
                        isLoading={busyPayoutId === r.id}
                        onClick={() => payoutAction(r.id, "reject")}
                      >
                        رفض
                      </SovereignButton>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-center text-[11px] font-bold text-white/35">
              لا طلبات سحب في الطابور حالياً
            </p>
          )}
        </GlassPanel>
      )}

      {/* طابور توثيق الكيانات التجارية (KYB) — المراجعة البشرية هي القرار النهائي */}
      {!adminLoading && <KybAdminQueue refreshKey={refreshKey} />}

      {/* سجل النشاط */}
      {!adminLoading && (
        <GlassPanel variant="obsidian" gradientBorder className="rounded-[32px] p-6">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-black text-white">
            <History className="h-4 w-4 text-sovereign-gold" />
            سجل النشاط
          </h3>
          {logs.length > 0 ? (
            <ol className="max-h-64 space-y-2 overflow-y-auto pe-1">
              {logs.map((l) => (
                <li
                  key={l.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-2.5"
                >
                  <div className="space-y-0.5 text-right">
                    <p className="text-[11px] font-bold text-white/70">{l.description}</p>
                    <p dir="ltr" className="text-[9px] font-mono text-white/25">
                      {l.userEmail}
                      {l.ip ? ` · ${l.ip}` : ""}
                    </p>
                  </div>
                  <p dir="ltr" className="shrink-0 text-[9px] font-mono text-white/25">
                    {new Date(l.createdAt).toLocaleString("ar-DZ")}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-center text-[11px] font-bold text-white/35">
              لا نشاط مُسجّل بعد في سجل النشاط
            </p>
          )}
        </GlassPanel>
      )}

      {/* طلبات الحجز — جدول مقتضب */}
      {!adminLoading && (
        <GlassPanel variant="obsidian" gradientBorder className="rounded-[32px] p-6">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-black text-white">
            <ClipboardList className="h-4 w-4 text-sovereign-gold" />
            طلبات الحجز
            <span className="text-[10px] font-bold text-white/35">
              ({bookings.length})
            </span>
          </h3>
          {bookings.length > 0 ? (
            <div className="max-h-72 overflow-y-auto rounded-2xl border border-white/10">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/10 hover:bg-transparent">
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      المستأجر
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      المنتج
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      الحالة
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      الضمان
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      المبلغ
                    </TableHead>
                    <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                      التاريخ
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bookings.map((b) => (
                    <TableRow key={b.id} className="border-white/5 hover:bg-white/[0.02]">
                      <TableCell className="text-right text-[11px] font-bold text-white/80">
                        {b.renter}
                      </TableCell>
                      <TableCell className="text-right text-[11px] font-bold text-white/70">
                        {b.productName}
                      </TableCell>
                      <TableCell className="text-right">
                        <span
                          className={cn(
                            "rounded-full border px-2.5 py-1 text-[10px] font-black",
                            STATUS_CHIPS[b.status] ?? "border-white/10 bg-white/[0.03] text-white/70"
                          )}
                        >
                          {STATUS_LABELS[b.status] ?? b.statusAr}
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-[10px] font-bold text-white/60">
                        {ESCROW_LABELS[b.escrowStatus] ?? b.escrowStatus}
                      </TableCell>
                      <TableCell className="text-right text-[11px] font-black text-sovereign-gold">
                        {formatDZD(b.totalPrice)}
                      </TableCell>
                      <TableCell
                        dir="ltr"
                        className="text-right text-[9px] font-mono text-white/30"
                      >
                        {new Date(b.createdAt).toLocaleDateString("ar-DZ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-center text-[11px] font-bold text-white/35">
              لا حجوزات بعد
            </p>
          )}
        </GlassPanel>
      )}

      {/* التحليلات والإيرادات — جسر 7-c (مدير/طاقم فقط) */}
      <AnalyticsPanel refreshKey={refreshKey} />
    </>
  );
}

/* ═══ تقرير الذكاء السوقي — منقول من المانح (api/analytics/
 * intelligence/report) بصيغته camelCase الجديدة ═══ */
interface IntelligenceReport {
  overview: {
    totalProducts: number;
    totalVendors: number;
    totalUsers: number;
    completedBookings: number;
    totalRevenue: number;
    averageRating: number;
    premiumProducts: number;
    verifiedProducts: number;
  };
  categories: { name: string; slug: string; productCount: number }[];
  topCities: { city: string; productCount: number }[];
  bookingStatus: { status: string; count: number }[];
  generatedAt: string;
}

/* ═══════════════════════════════════════════════════════════════
 * التحليلات والإيرادات (جسر 7-c): تجلب لوحة التحليلات وسلسلة الإيراد
 * والمنتجات الأكثر طلباً وتقرير المبيعات بالتوازي من /api/analytics/*،
 * وتعرضها كبلاطات إحصاء + قائمة إيراد آخر عشرة أيام + قائمة منتجات
 * مقتضبة + رقائق ملخص المبيعات — بلا مكتبات رسوم. تُعرض داخل أقسام
 * الإدارة فقط (البوابة في AdminSections أعلاه + الدور على الخادم).
 * ═══════════════════════════════════════════════════════════════ */
function AnalyticsPanel({ refreshKey }: { refreshKey: number }) {
  const [dash, setDash] = useState<AnalyticsDashboard | null>(null);
  const [revenue, setRevenue] = useState<AnalyticsRevenuePoint[]>([]);
  const [topProducts, setTopProducts] = useState<AnalyticsTopProduct[]>([]);
  const [sales, setSales] = useState<AnalyticsSalesReport | null>(null);
  const [intel, setIntel] = useState<IntelligenceReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ── جلب التحليلات الأربعة بالتوازي ──
  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch("/api/analytics/admin/dashboard"),
      fetch("/api/analytics/admin/revenue?days=30"),
      fetch("/api/analytics/products/top-products"),
      fetch("/api/analytics/admin/sales-report?days=30"),
    ])
      .then(async ([d, r, p, s]) => {
        if (!alive) return;
        if (!d.ok || !r.ok || !p.ok || !s.ok) {
          const worst = [d, r, p, s].find((r2) => !r2.ok)!;
          const j = await worst.json().catch(() => null);
          throw new Error(j?.error ?? "تعذّر تحميل تقارير النظام");
        }
        const [dj, rj, pj, sj] = await Promise.all([
          d.json(),
          r.json(),
          p.json(),
          s.json(),
        ]);
        setDash(dj);
        setRevenue(Array.isArray(rj) ? rj : []);
        setTopProducts(Array.isArray(pj) ? pj : []);
        setSales(sj);
        setError(null);
      })
      .catch(() => {
        if (alive) setError("تعذّر تحميل التحليلات — حاول مجدداً");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  // ── تقرير الذكاء السوقي — جلب مستقل لا يُسقط بقية اللوحة ──
  useEffect(() => {
    let alive = true;
    fetch("/api/analytics/intelligence/report")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: IntelligenceReport | null) => {
        if (alive && j && j.overview) setIntel(j);
      })
      .catch(() => {
        /* الذكاء السوقي ترف تحليلي: فشله لا يعطّل سائر اللوحة */
      });
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  if (loading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-28 rounded-[28px] bg-white/5" />
        <Skeleton className="h-64 rounded-[32px] bg-white/5" />
      </div>
    );
  }

  const dashTiles = dash
    ? [
        {
          icon: Users,
          label: "الأعضاء",
          value: String(dash.totalUsers),
          hint: "حسابات مسجّلة",
        },
        {
          icon: Building2,
          label: "البائعون",
          value: String(dash.totalVendors),
          hint: "متاجر مسجّلة",
        },
        {
          icon: ShoppingBag,
          label: "المنتجات",
          value: String(dash.totalProducts),
          hint: `متاح ${dash.activeProducts}`,
        },
        {
          icon: CalendarDays,
          label: "الحجوزات",
          value: String(dash.totalBookings),
          hint: `معلّق ${dash.pendingBookings} · مكتمل ${dash.completedBookings}`,
        },
        {
          icon: Banknote,
          label: "إيراد المكتمل",
          value: formatDZD(dash.completedRevenue),
          hint: "إجمالي محصّل",
        },
        {
          icon: Banknote,
          label: "إيراد معلّق",
          value: formatDZD(dash.pendingRevenue),
          hint: "بانتظار التأكيد",
        },
        {
          icon: Activity,
          label: "إيراد جارٍ",
          value: formatDZD(dash.activeRevenue),
          hint: "حجوزات نشطة",
        },
        {
          icon: TrendingUp,
          label: "نمو الشهر",
          value: `${dash.growthPercent}%`,
          hint: `${dash.thisMonthBookings} هذا الشهر · ${dash.lastMonthBookings} الفائت`,
        },
      ]
    : [];

  // آخر عشرة أيام — الأحدث أولاً
  const last10 = revenue.slice(-10).reverse();

  return (
    <GlassPanel
      variant="obsidian"
      gradientBorder
      className="rounded-[32px] p-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-white">
          <TrendingUp className="h-4 w-4 text-sovereign-gold" />
          التحليلات والإيرادات
        </h3>
        {sales && (
          <span className="text-[10px] font-black text-white/40">
            آخر {sales.periodDays} يوماً · {formatDZD(sales.totalRevenue)}
          </span>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {dash && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {dashTiles.map((t) => (
            <div
              key={t.label}
              className="flex flex-col items-center gap-1.5 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 text-center"
            >
              <t.icon className="h-4 w-4 text-sovereign-gold" />
              <span className="text-base font-black text-white">{t.value}</span>
              <span className="text-[10px] font-black text-white/40">
                {t.label}
              </span>
              <span className="text-[8px] font-bold text-white/25">
                {t.hint}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* سلسلة الإيراد اليومي — آخر عشرة أيام */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
          <h4 className="mb-3 flex items-center gap-2 text-xs font-black text-white">
            <TrendingUp className="h-3.5 w-3.5 text-sovereign-gold" />
            إيراد آخر عشرة أيام
          </h4>
          {last10.length > 0 ? (
            <ol className="max-h-96 space-y-2 overflow-y-auto pe-1">
              {last10.map((r) => (
                <li
                  key={r.date}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-2.5"
                >
                  <div className="space-y-0.5 text-right">
                    <p dir="ltr" className="text-[11px] font-black text-white/75">
                      {new Date(r.date).toLocaleDateString("ar-DZ")}
                    </p>
                    <p className="text-[9px] font-bold text-white/30">
                      {r.bookings} حجزاً مكتمل
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-black text-sovereign-gold">
                    {formatDZD(r.revenue)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-center text-[11px] font-bold text-white/35">
              لا إيراد مسجّل في النافذة الحالية
            </p>
          )}
        </div>

        {/* المنتجات الأكثر طلباً */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
          <h4 className="mb-3 flex items-center gap-2 text-xs font-black text-white">
            <ShoppingBag className="h-3.5 w-3.5 text-sovereign-gold" />
            المنتجات الأكثر طلباً
          </h4>
          {topProducts.length > 0 ? (
            <ol className="max-h-96 space-y-2 overflow-y-auto pe-1">
              {topProducts.map((p, i) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-2.5"
                >
                  <div className="space-y-0.5 text-right">
                    <p className="text-[11px] font-black text-white/80">
                      {i + 1}. {p.nameAr}
                    </p>
                    <p className="text-[9px] font-bold text-white/30">
                      {p.bookings} حجزاً مكتمل · التقييم {" "}
                      {p.rating.toFixed(1)}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-black text-sovereign-gold">
                    {formatDZD(p.revenue)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-center text-[11px] font-bold text-white/35">
              لا منتجات في الترتيب بعد
            </p>
          )}
        </div>
      </div>

      {/* تقرير الذكاء السوقي — منقول من المانح (intelligence/report) */}
      {intel && (
        <div className="mt-5 space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-xs font-black text-white">
              <BrainCircuit className="h-3.5 w-3.5 text-sovereign-gold" />
              تقرير الذكاء السوقي
            </h4>
            <span className="text-[9px] font-bold text-white/25">
              وُلّد {new Date(intel.generatedAt).toLocaleString("ar-DZ")}
            </span>
          </div>

          {/* رقائق النظرة العامة */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10 px-3 py-1.5 text-[10px] font-black text-sovereign-gold">
              متوسط التقييم {intel.overview.averageRating.toFixed(1)}
            </span>
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/60">
              {intel.overview.premiumProducts} منتجاً مميزاً
            </span>
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/60">
              {intel.overview.verifiedProducts} منتجاً موثقاً
            </span>
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/60">
              إيراد المكتمل {formatDZD(intel.overview.totalRevenue)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* أقوى الفئات عرضاً */}
            <div>
              <h5 className="mb-2 flex items-center gap-1.5 text-[10px] font-black text-white/50">
                <Star className="h-3 w-3 text-sovereign-gold" /> أقوى الفئات عرضاً
              </h5>
              {intel.categories.length > 0 ? (
                <ol className="max-h-48 space-y-1.5 overflow-y-auto pe-1">
                  {intel.categories.slice(0, 6).map((c) => (
                    <li
                      key={c.slug}
                      className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.02] px-3 py-1.5"
                    >
                      <span className="text-[11px] font-bold text-white/70">
                        {c.name}
                      </span>
                      <span className="text-[10px] font-black text-sovereign-gold">
                        {c.productCount} منتجاً
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-center text-[11px] font-bold text-white/35">
                  لا فئات بعد
                </p>
              )}
            </div>

            {/* المدن الأعلى عرضاً */}
            <div>
              <h5 className="mb-2 flex items-center gap-1.5 text-[10px] font-black text-white/50">
                <MapPin className="h-3 w-3 text-sovereign-gold" /> المدن الأعلى عرضاً
              </h5>
              {intel.topCities.length > 0 ? (
                <ol className="max-h-48 space-y-1.5 overflow-y-auto pe-1">
                  {intel.topCities.slice(0, 6).map((c) => (
                    <li
                      key={c.city}
                      className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.02] px-3 py-1.5"
                    >
                      <span className="text-[11px] font-bold text-white/70">
                        {c.city}
                      </span>
                      <span className="text-[10px] font-black text-sovereign-gold">
                        {c.productCount} منتجاً
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-center text-[11px] font-bold text-white/35">
                  لا توزيع جغرافي بعد
                </p>
              )}
            </div>
          </div>

          {/* توزيع حالات الحجز */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black text-white/40">
              توزيع الحجوزات:
            </span>
            {intel.bookingStatus.map((s) => (
              <span
                key={s.status}
                className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/60"
              >
                {STATUS_LABELS[s.status] ?? s.status} · {s.count}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* رقائق ملخص تقرير المبيعات */}
      {sales && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10 px-3 py-1.5 text-[10px] font-black text-sovereign-gold">
            إجمالي الفترة {formatDZD(sales.totalRevenue)}
          </span>
          <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/60">
            {sales.totalBookings} حجزاً مكتمل
          </span>
          <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/60">
            نافذة {sales.periodDays} يوماً
          </span>
          {sales.categories.slice(0, 3).map((c) => (
            <span
              key={c.categoryId}
              className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-black text-white/60"
            >
              {c.name} · {c.revenuePercentage}%
            </span>
          ))}
        </div>
      )}
    </GlassPanel>
  );
}
