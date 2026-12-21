"use client";

import React, { useEffect, useState } from "react";
import {
  Crown,
  ShieldCheck,
  Sparkles,
  Infinity as InfinityIcon,
  RefreshCw,
  AlertCircle,
  Check,
  XCircle,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import type { InsurancePlanItem, MyPlanItem, SubscriptionPlanItem } from "./types";
import { formatDZD } from "@/lib/payments/dzd";
import { cn } from "@/lib/utils";

interface PlansData {
  subscriptions: SubscriptionPlanItem[];
  insurance: InsurancePlanItem[];
  myPlans: MyPlanItem[];
}

/** الاشتراكات والتأمين السيادي. */
export function PlansView({
  session,
  onRequireLogin,
}: {
  session: { email: string } | null;
  onRequireLogin: () => void;
}) {
  const [data, setData] = useState<PlansData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/plans")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل الخطط — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, [session]);

  // رصيد المحفظة لحاجز الكفاية قبل أي شراء (عند وجود جلسة فقط)
  useEffect(() => {
    // ملاحظة: لا setState متزامن هنا (قاعدة set-state-in-effect) —
    // بلا جلسة لا يُعرض الرصيد أصلاً
    if (!session) return;
    fetch("/api/wallet")
      .then(async (res) => {
        if (!res.ok) return;
        const json = await res.json();
        if (typeof json?.walletBalance === "number") {
          setWalletBalance(json.walletBalance);
        }
      })
      .catch(() => {});
  }, [session]);

  const load = () => {
    fetch("/api/plans")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setData(json);
      })
      .catch(() => setError("تعذّر تحميل الخطط — حاول مجدداً"));
  };

  const loadWallet = () => {
    fetch("/api/wallet")
      .then(async (res) => {
        if (!res.ok) return;
        const json = await res.json();
        if (typeof json?.walletBalance === "number") {
          setWalletBalance(json.walletBalance);
        }
      })
      .catch(() => {});
  };

  // ── الاشتراك في خطة ──
  const subscribe = async (p: SubscriptionPlanItem) => {
    if (!session) {
      onRequireLogin();
      return;
    }
    setBusyPlan(`sub-${p.id}`);
    setActionError(null);
    try {
      const res = await fetch("/api/subscriptions/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: p.id }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(json?.error ?? "تعذّر تنفيذ الاشتراك");
        return;
      }
      setFlash(
        `تم الاشتراك في خطة "${p.nameAr}" بنجاح — خصم ${formatDZD(p.price)} من المحفظة، والاشتراك صالح 30 يوماً.`
      );
      load();
      loadWallet();
    } catch {
      setActionError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setBusyPlan(null);
    }
  };

  // ── إلغاء الاشتراك النشط ──
  const cancelSubscription = async () => {
    if (!session) {
      onRequireLogin();
      return;
    }
    setBusyPlan("cancel");
    setActionError(null);
    try {
      const res = await fetch("/api/subscriptions/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(json?.error ?? "تعذّر إلغاء الاشتراك");
        return;
      }
      setFlash("تم إلغاء اشتراكك النشط بنجاح — يمكنك الاشتراك مجدداً في أي وقت.");
      load();
    } catch {
      setActionError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setBusyPlan(null);
    }
  };

  // ── شراء بوليصة تأمين مستقلة ──
  const buyInsurance = async (p: InsurancePlanItem) => {
    if (!session) {
      onRequireLogin();
      return;
    }
    setBusyPlan(`ins-${p.id}`);
    setActionError(null);
    try {
      const res = await fetch("/api/insurance/purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: p.id }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(json?.error ?? "تعذّر شراء التأمين");
        return;
      }
      setFlash(
        `تم شراء خطة التأمين "${p.nameAr}" بنجاح — خصم ${formatDZD(p.price)} من المحفظة.`
      );
      loadWallet();
    } catch {
      setActionError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setBusyPlan(null);
    }
  };

  /** حاجز كفاية الرصيد: زر معطّل + تلميح عربي عند نقص الرصيد. */
  const balanceGate = (price: number) => {
    const insufficient = session && walletBalance !== null && walletBalance < price;
    return { insufficient };
  };

  return (
    <section aria-label="الاشتراكات والتأمين" className="w-full max-w-4xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Crown className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">الاشتراكات والتأمين</h2>
            <p className="text-[11px] font-bold text-white/40">
              عضويات سيادية وتغطية حماية للقطع الثمينة
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث الخطط">
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {session && walletBalance !== null && (
        <p className="text-[11px] font-bold text-white/40">
          رصيد محفظتك الحالي: <span className="text-sovereign-gold">{formatDZD(walletBalance)}</span>
        </p>
      )}

      {flash && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4"
        >
          <p className="text-xs font-bold leading-relaxed text-emerald-300">{flash}</p>
          <button
            onClick={() => setFlash(null)}
            aria-label="إغلاق الرسالة"
            className="shrink-0 text-emerald-300/60 hover:text-emerald-200"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </div>
      )}

      {actionError && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <p className="text-xs font-bold leading-relaxed text-red-300">{actionError}</p>
          <button
            onClick={() => setActionError(null)}
            aria-label="إغلاق رسالة الخطأ"
            className="shrink-0 text-red-300/60 hover:text-red-200"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {loading && (
        <div className="space-y-5">
          <Skeleton className="h-40 rounded-[32px] bg-white/5" />
          <Skeleton className="h-32 rounded-[32px] bg-white/5" />
        </div>
      )}

      {/* اشتراكي الحالي */}
      {!loading && data && data.myPlans.length > 0 && (
        <GlassPanel variant="gold" className="flex flex-wrap items-center justify-between gap-4 rounded-[28px] p-5">
          <div className="flex items-center gap-3">
            <Sparkles className="h-5 w-5 text-sovereign-gold" />
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                اشتراكك النشط
              </p>
              <p className="text-sm font-black text-sovereign-gold">
                {data.myPlans[0].planNameAr}
              </p>
              {data.myPlans[0].endDate && (
                <p dir="ltr" className="text-[10px] font-mono text-white/40">
                  حتى {new Date(data.myPlans[0].endDate).toLocaleDateString("ar-DZ")}
                </p>
              )}
            </div>
          </div>
          {session && (
            <SovereignButton
              variant="secondary"
              size="sm"
              isLoading={busyPlan === "cancel"}
              disabled={busyPlan === "cancel"}
              onClick={() => void cancelSubscription()}
            >
              <XCircle className="h-4 w-4" />
              إلغاء الاشتراك
            </SovereignButton>
          )}
        </GlassPanel>
      )}

      {/* خطط الاشتراك */}
      {!loading && data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
              <Crown className="h-4 w-4 text-sovereign-gold" />
              عضويات المنصة
            </h3>
            {!session && (
              <SovereignButton variant="secondary" size="sm" onClick={onRequireLogin}>
                سجّل دخولك للاشتراك
              </SovereignButton>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {data.subscriptions.map((p, i) => {
              const { insufficient } = balanceGate(p.price);
              return (
                <article
                  key={p.id}
                  className={cn(
                    "flex flex-col gap-3 rounded-[28px] border p-5",
                    i === 2
                      ? "border-sovereign-gold/40 bg-sovereign-gold/5"
                      : "border-white/10 bg-white/[0.03]"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-black text-white">{p.nameAr}</h4>
                    {i === 2 && (
                      <span className="rounded-full bg-sovereign-gold/15 px-2 py-0.5 text-[9px] font-black text-sovereign-gold">
                        الأكثر اختياراً
                      </span>
                    )}
                  </div>
                  <p className="text-lg font-black text-sovereign-gold">
                    {p.price === 0 ? "مجاني" : formatDZD(p.price)}
                    {p.price > 0 && (
                      <span className="text-[10px] font-bold text-white/35"> /شهر</span>
                    )}
                  </p>
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-white/50">
                    {p.bookingsLimit === -1 ? (
                      <>
                        <InfinityIcon className="h-3.5 w-3.5 text-sovereign-gold" />
                        حجوزات غير محدودة
                      </>
                    ) : (
                      `${p.bookingsLimit} حجوزات شهرياً`
                    )}
                  </p>
                  <ul className="space-y-1.5">
                    {p.features.slice(0, 4).map((f, fi) => (
                      <li key={fi} className="flex items-start gap-1.5 text-[10px] font-bold text-white/55">
                        <Check className="mt-0.5 h-3 w-3 shrink-0 text-sovereign-gold" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  {session && (
                    <div className="mt-auto space-y-1.5 pt-2">
                      <SovereignButton
                        variant="primary"
                        size="sm"
                        className="w-full"
                        disabled={insufficient || busyPlan === `sub-${p.id}`}
                        isLoading={busyPlan === `sub-${p.id}`}
                        onClick={() => void subscribe(p)}
                      >
                        {insufficient ? <AlertCircle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                        اشترك الآن
                      </SovereignButton>
                      {insufficient && (
                        <p className="text-center text-[9px] font-bold leading-relaxed text-red-300/70">
                          رصيد المحفظة غير كافٍ — عبّئ المحفظة أولاً
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* التأمين */}
      {!loading && data && data.insurance.length > 0 && (
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-black text-white/80">
            <ShieldCheck className="h-4 w-4 text-sovereign-gold" />
            خطط التأمين السيادي
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {data.insurance.map((p) => {
              const { insufficient } = balanceGate(p.price);
              return (
                <article
                  key={p.id}
                  className="flex flex-col gap-3 rounded-[28px] border border-white/10 bg-white/[0.03] p-5"
                >
                  <h4 className="text-sm font-black text-white">{p.nameAr}</h4>
                  <p className="text-base font-black text-sovereign-gold">
                    {formatDZD(p.price)}
                    <span className="text-[10px] font-bold text-white/35"> /بوليصة</span>
                  </p>
                  {p.coverageAr && (
                    <p className="text-xs leading-relaxed text-white/50">
                      {p.coverageAr}
                    </p>
                  )}
                  {session && (
                    <div className="mt-auto space-y-1.5 pt-2">
                      <SovereignButton
                        variant="secondary"
                        size="sm"
                        className="w-full"
                        disabled={insufficient || busyPlan === `ins-${p.id}`}
                        isLoading={busyPlan === `ins-${p.id}`}
                        onClick={() => void buyInsurance(p)}
                      >
                        {insufficient ? <AlertCircle className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                        شراء التأمين
                      </SovereignButton>
                      {insufficient && (
                        <p className="text-center text-[9px] font-bold leading-relaxed text-red-300/70">
                          رصيد المحفظة غير كافٍ — عبّئ المحفظة أولاً
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* ═══ الرسوم بشفافية كاملة (12-COMPETITIVE §7 بند 6 — درس Vinted/Wise) ═══
          «ادفع فقط لما تستعمل — ولا رسوم خفية» — جدول كل رسوم المنصة في مكان
          واحد: العمولة وخيار «من يدفع» (RentSpree)، الوديعة، رسوم التأخير
          المسقفة، التأمين، والاشتراكات. تُقرأ قبل أي حجز بلا مفاجآت. */}
      {!loading && (
        <GlassPanel variant="obsidian" className="rounded-[28px] p-5">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-sovereign-gold" />
            <h3 className="text-sm font-black text-white">
              الرسوم بشفافية كاملة — لا رسوم خفية
            </h3>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-white/40">
            نعرض كل رسم قبل السداد بلا استثناء (درس Vinted/Wise: الشفافية تُبنى
            بها الثقة). كل المبالغ بالدينار الجزائري وقابلة للمراجعة وقت الحجز.
          </p>
          <ul className="mt-3 divide-y divide-white/5">
            {[
              {
                t: "عمولة خدمة المنصة",
                v: "≈ 10% من الكراء",
                d: "قابلة لإعادة التوزيع بخيار «من يدفع» وقت الحجز: المؤجر / المستأجر / مناصفة (درس RentSpree)",
              },
              {
                t: "وديعة العناية (الضمان)",
                v: "وديعة المنتج أو ≈ 30% من الكراء",
                d: "محتجزة في الضمان وتُسترد كاملة عند سلامة الإرجاع — ليست رسمًا",
              },
              {
                t: "رسوم التأخير اليومي",
                v: "30% من السعر اليومي",
                d: "عند تجاوز موعد الإرجاع — مسقفة بسقف الوديعة المحتجزة فقط، بلا فوائد فوقها",
              },
              {
                t: "تأمين التلف",
                v: "حسب خطة التأمين المختارة",
                d: "اختياري تمامًا — يُعرض سعره صراحةً قبل إتمام الحجز",
              },
              {
                t: "الاشتراكات",
                v: "حسب الخطة (المجانية متاحة)",
                d: "تُحدّ حجوزات الخطة لا تُقيد الميزات الأساسية — والإلغاء بضغطة",
              },
              {
                t: "السحب/التحويل بين المحافظ",
                v: "0 دج داخل المنصة",
                d: "لا رسوم سحب من محفظتك إلى حسابك البريدي (CCP) في حدود سياسات التسوية",
              },
            ].map((row) => (
              <li key={row.t} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
                <p className="text-[11.5px] font-black text-white/85">
                  {row.t}
                  <span className="me-2 text-[10px] font-bold text-sovereign-gold">{row.v}</span>
                </p>
                <p className="w-full text-[9.5px] leading-relaxed text-white/40">{row.d}</p>
              </li>
            ))}
          </ul>
        </GlassPanel>
      )}
    </section>
  );
}
