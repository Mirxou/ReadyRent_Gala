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
  Banknote,
  CheckCircle2,
  ClipboardList,
  History,
  BrainCircuit,
  MapPin,
  Star,
  Lock,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { isStaff } from "@/lib/roles";
import { apiGet, apiSend } from "@/lib/api-client";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { SovereignRadar } from "@/shared/components/sovereign/sovereign-radar";
import type { AuditEntry, RevenueEntry, SystemStats } from "./types";
import { BOOKING_STATUS_LABELS_AR as STATUS_LABELS } from "@/lib/status-labels";
import { formatDZD } from "@/lib/payments/dzd";
import { KybAdminQueue } from "./admin/kyb-admin-queue";
import type { AdminUserRow } from "./admin/users-panel";
import { UsersPanel } from "./admin/users-panel";
import type { AdminPayoutRow } from "./admin/payouts-panel";
import { PayoutsPanel } from "./admin/payouts-panel";
import type { AdminLogRow } from "./admin/logs-panel";
import { LogsPanel } from "./admin/logs-panel";
import type { AdminBookingRow } from "./admin/bookings-panel";
import { BookingsPanel } from "./admin/bookings-panel";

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
    apiGet<SystemData>("/api/system?audit=1")
      .then((r) => {
        if (!r.ok) throw new Error(r.error);
        setData(r.data);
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
  const [pulseLoading, setPulseLoading] = useState(true);
  const [usersLoading, setUsersLoading] = useState(true);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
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
  // بوابة التحميل الأولى: الأقسام تظهر حين يكتمل الجلب الأول لكل نطاق؛
  // إعادة الجلب اللاحقة لنطاق واحد تحدث البيانات في مكانها بلا وميض.
  const allFirstLoadDone = !pulseLoading && !usersLoading && !payoutsLoading;

  // ── قراءة دور الجلسة (البوابة) ──
  useEffect(() => {
    let alive = true;
    apiGet<{ user?: { id: string; role: string } | null }>("/api/auth/session")
      .then((r) => {
        if (!alive) return;
        const u = r.ok ? r.data?.user : null;
        setMe(u ? { id: u.id, role: u.role } : null);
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

  // ── جلب بيانات الإدارة — آثار لكل نطاق بدل حزمة واحدة: تحديث مستخدم
  // لا يعيد جلب المدفوعات/السجلات/الحجوزات العاطلة، والعكس. الحدود غير
  // متزامنة أولاً (قاعدة set-state-in-effect) في كل أثر. ──
  const pulseUrlDeps = [me, refreshKey] as const;
  const usersUrlDeps = [me, refreshKey, usersVersion, debouncedQuery, roleFilter] as const;
  const payoutsUrlDeps = [me, refreshKey, payoutsVersion] as const;

  // (أ) نبض النظام المشترك: إحصائيات + سجلات + حجوزات (قراءة فقط)
  useEffect(() => {
    if (pulseUrlDeps[0] === undefined || pulseUrlDeps[0] === null) return;
    if (!isStaff(pulseUrlDeps[0].role)) return;
    let alive = true;
    const run = async () => {
      await Promise.resolve();
      if (!alive) return;
      setPulseLoading(true);
      Promise.all([
        apiGet<{ stats?: AdminBookingStats }>("/api/admin/bookings/stats"),
        apiGet<{ logs?: AdminLogRow[] }>("/api/admin/activity-logs"),
        apiGet<{ bookings?: AdminBookingRow[] }>("/api/admin/bookings"),
      ])
        .then(([s, l, b]) => {
          if (!alive) return;
          if (!s.ok || !l.ok || !b.ok) {
            const worst = [s, l, b].find((r) => !r.ok)!;
            throw new Error(worst.ok ? "تعذّر تحميل نبض النظام" : worst.error);
          }
          setStats(s.data?.stats ?? null);
          setLogs(l.data?.logs ?? []);
          setBookings(b.data?.bookings ?? []);
        })
        .catch((e) => {
          if (alive)
            setAdminError(
              e instanceof Error && e.message ? e.message : "تعذّر تحميل بيانات الإدارة — حاول مجدداً"
            );
        })
        .finally(() => {
          if (alive) setPulseLoading(false);
        });
    };
    void run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, pulseUrlDeps);

  // (ب) المستخدمون — مفاتيحه: النسخة + البحث + المرشّح فقط
  useEffect(() => {
    if (usersUrlDeps[0] === undefined || usersUrlDeps[0] === null) return;
    if (!isStaff(usersUrlDeps[0].role)) return;
    let alive = true;
    const run = async () => {
      await Promise.resolve();
      if (!alive) return;
      setUsersLoading(true);
      const q = debouncedQuery.trim();
      const usersUrl = `/api/admin/users?q=${encodeURIComponent(q)}${
        roleFilter !== "all" ? `&role=${roleFilter}` : ""
      }`;
      apiGet<{ users?: AdminUserRow[]; total?: number }>(usersUrl)
        .then((u) => {
          if (!alive) return;
          if (!u.ok || !u.data) throw new Error(u.ok ? "لا بيانات" : u.error);
          setUsers(u.data.users ?? []);
          setUsersTotal(u.data.total ?? 0);
        })
        .catch((e) => {
          if (alive)
            setAdminError(
              e instanceof Error && e.message ? e.message : "تعذّر تحميل المستخدمين — حاول مجدداً"
            );
        })
        .finally(() => {
          if (alive) setUsersLoading(false);
        });
    };
    void run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, usersUrlDeps);

  // (ج) طلبات السحب — مفتاحها نسخة المدفوعات فقط
  useEffect(() => {
    if (payoutsUrlDeps[0] === undefined || payoutsUrlDeps[0] === null) return;
    if (!isStaff(payoutsUrlDeps[0].role)) return;
    let alive = true;
    const run = async () => {
      await Promise.resolve();
      if (!alive) return;
      setPayoutsLoading(true);
      apiGet<{
        requests?: AdminPayoutRow[];
        pendingCount?: number;
        pendingAmount?: number;
      }>("/api/admin/payout-requests")
        .then((p) => {
          if (!alive) return;
          if (!p.ok || !p.data) throw new Error(p.ok ? "لا بيانات" : p.error);
          setPayouts(p.data.requests ?? []);
          setPayoutsPending({
            count: p.data.pendingCount ?? 0,
            amount: p.data.pendingAmount ?? 0,
          });
        })
        .catch((e) => {
          if (alive)
            setAdminError(
              e instanceof Error && e.message ? e.message : "تعذّر تحميل طلبات السحب — حاول مجدداً"
            );
        })
        .finally(() => {
          if (alive) setPayoutsLoading(false);
        });
    };
    void run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, payoutsUrlDeps);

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
      const r = await apiSend<unknown>(`/api/admin/users/${u.id}`, "PATCH", payload);
      if (!r.ok) {
        setAdminError(r.error);
        return;
      }
      setNotice(describe);
      setUsersVersion((v) => v + 1);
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
      const r = await apiSend<unknown>(`/api/admin/payout-requests/${id}`, "PATCH", {
        action,
        note,
      });
      if (!r.ok) {
        setAdminError(r.error);
        return;
      }
      setNotice(
        action === "approve"
          ? "تمت الموافقة على طلب السحب — أُخطر صاحبه"
          : "تم رفض طلب السحب — أُخطر صاحبه بالسبب"
      );
      setPayoutsVersion((v) => v + 1);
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

      {!allFirstLoadDone && (
        <div className="space-y-5">
          <Skeleton className="h-28 rounded-[28px] bg-white/5" />
          <Skeleton className="h-64 rounded-[32px] bg-white/5" />
        </div>
      )}

      {!allFirstLoadDone && stats && (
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

      {/* لوحات الإدارة — العرض في views/admin/، التنسيق هنا */}
      {!allFirstLoadDone && (
        <UsersPanel
          users={users}
          usersTotal={usersTotal}
          queryInput={queryInput}
          onQueryChange={setQueryInput}
          roleFilter={roleFilter}
          onRoleFilterChange={setRoleFilter}
          isAdmin={isAdmin}
          busyUserId={busyUserId}
          currentUserId={me?.id ?? null}
          onPatchUser={patchUser}
        />
      )}

      {!allFirstLoadDone && (
        <PayoutsPanel
          payouts={payouts}
          payoutsPending={payoutsPending}
          payoutNotes={payoutNotes}
          onNoteChange={(id, value) =>
            setPayoutNotes((prev) => ({ ...prev, [id]: value }))
          }
          isAdmin={isAdmin}
          busyPayoutId={busyPayoutId}
          onAction={payoutAction}
        />
      )}

      {/* طابور توثيق الكيانات التجارية (KYB) — المراجعة البشرية هي القرار النهائي */}
      {!allFirstLoadDone && <KybAdminQueue refreshKey={refreshKey} />}

      {!allFirstLoadDone && <LogsPanel logs={logs} />}

      {!allFirstLoadDone && <BookingsPanel bookings={bookings} />}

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
      apiGet<AnalyticsDashboard>("/api/analytics/admin/dashboard"),
      apiGet<AnalyticsRevenuePoint[]>("/api/analytics/admin/revenue?days=30"),
      apiGet<AnalyticsTopProduct[]>("/api/analytics/products/top-products"),
      apiGet<AnalyticsSalesReport>("/api/analytics/admin/sales-report?days=30"),
    ])
      .then(([d, r, p, s]) => {
        if (!alive) return;
        if (!d.ok || !r.ok || !p.ok || !s.ok) {
          // أقسى استجابة فاشلة تحمل رسالة الخادم — تبتلعها رسالة اللوحة الموحدة كما كان
          const worst = [d, r, p, s].find((r2) => !r2.ok)!;
          throw new Error(worst.ok ? "تعذّر تحميل تقارير النظام" : worst.error);
        }
        setDash(d.data);
        setRevenue(Array.isArray(r.data) ? r.data : []);
        setTopProducts(Array.isArray(p.data) ? p.data : []);
        setSales(s.data);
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
    apiGet<IntelligenceReport>("/api/analytics/intelligence/report")
      .then((r) => (r.ok ? r.data : null))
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
