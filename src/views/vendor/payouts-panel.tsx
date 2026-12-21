"use client";

// لوحة طلبات السحب — انبثاق من vendor-view: جلبها وحالتها وإجراءاتها هنا.

import { useCallback, useEffect, useState } from "react";
import {
  Banknote,
  ClipboardList,
  TrendingUp,
  XCircle,
  Wallet,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";
import { formatDZD } from "@/lib/payments/dzd";

interface PayoutsPayload {
  vendor: { id: string; nameAr: string };
  balance: {
    earned: number;
    committed: number;
    available: number;
    withdrawn: number;
    pendingRequests: number;
  };
  walletBalance: number;
  minPayout: number;
  maxPayout: number;
  methods: { id: string; labelAr: string }[];
  requests: PayoutRequestItem[];
}

interface PayoutRequestItem {
  id: string;
  amount: number;
  method: string | null;
  methodLabelAr: string;
  accountName: string | null;
  accountNumber: string | null;
  status: string;
  statusLabelAr: string;
  adminNote: string | null;
  transferRef: string | null;
  processedAt: string | null;
  createdAt: string;
}

const payoutStatusStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  approved: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  paid: "border-sovereign-gold/40 bg-sovereign-gold/10 text-sovereign-gold",
  rejected: "border-red-400/30 bg-red-400/10 text-red-300",
};

const PAYOUT_METHOD_HINTS: Record<string, string> = {
  ccp: "رقم الحساب البريدي: بين 8 و 20 رقماً",
  baridimob: "رقم RIP (باريدي موب): 20 رقماً",
  rib: "رقم RIB البنكي: 20 رقماً",
};
export function PayoutsPanel({ refreshKey }: { refreshKey: number }) {
  const [payouts, setPayouts] = useState<PayoutsPayload | null>(null);
  const [payoutsLoading, setPayoutsLoading] = useState(true);
  const [payoutFlash, setPayoutFlash] = useState<string | null>(null);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutMethod, setPayoutMethod] = useState("ccp");
  const [payoutDestination, setPayoutDestination] = useState("");
  const [payoutSubmitting, setPayoutSubmitting] = useState(false);

  const loadPayouts = useCallback(() => {
    // ملاحظة: لا setState متزامن هنا — المؤشر يبدأ true من useState
    // (قاعدة set-state-in-effect) وينتهي في finally
    fetch("/api/vendors/payout-requests")
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error ?? "خطأ");
        setPayouts(payload);
        setPayoutError(null);
      })
      .catch((e: Error) => {
        setPayoutError(e.message || "تعذّر تحميل طلبات السحب — حاول مجدداً");
      })
      .finally(() => {
        setPayoutsLoading(false);
      });
  }, []);

  useEffect(() => {
    loadPayouts();
  }, [loadPayouts, refreshKey]);

  const submitPayout = async () => {
    setPayoutError(null);
    setPayoutFlash(null);
    const amount = Number(payoutAmount);
    if (!Number.isInteger(amount) || amount <= 0) {
      setPayoutError("أدخل مبلغاً صحيحاً بالدينار");
      return;
    }
    if (!payoutDestination.trim()) {
      setPayoutError("وجهة السحب (رقم الحساب) مطلوبة");
      return;
    }
    setPayoutSubmitting(true);
    try {
      const res = await fetch("/api/vendors/payout-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          method: payoutMethod,
          destination: payoutDestination,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setPayoutError(payload?.error ?? "تعذّر إنشاء طلب السحب");
        return;
      }
      setPayoutFlash(
        `تم استلام طلب السحب بقيمة ${formatDZD(payload?.request?.amount ?? amount)} — سيتمّت مراجعته وتحويله من قبل الإدارة.`
      );
      setPayoutAmount("");
      setPayoutDestination("");
      loadPayouts();
    } catch {
      setPayoutError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setPayoutSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      <h2 className="flex items-center gap-3 text-lg font-black text-white">
        <Banknote className="h-5 w-5 text-sovereign-gold" />
        سحب الأرباح
        <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
          {payouts?.requests.length ?? 0}
        </span>
      </h2>

      {payoutFlash && (
        <p className="flex items-center justify-between gap-2 rounded-[24px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-bold text-emerald-300">
          {payoutFlash}
          <button
            onClick={() => setPayoutFlash(null)}
            aria-label="إغلاق الرسالة"
            className="shrink-0 text-emerald-300/60 hover:text-emerald-200"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </p>
      )}

      {payoutError && (
        <p className="flex items-center justify-between gap-2 rounded-[24px] border border-red-400/30 bg-red-400/10 px-4 py-3 text-xs font-bold text-red-300">
          {payoutError}
          <button
            onClick={() => setPayoutError(null)}
            aria-label="إغلاق رسالة الخطأ"
            className="shrink-0 text-red-300/60 hover:text-red-200"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </p>
      )}

      {payoutsLoading ? (
        <Skeleton className="h-48 w-full rounded-[24px]" />
      ) : payouts ? (
        <>
          {/* بطاقة الرصيد المتاح */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            <div className="col-span-2 flex flex-col items-center justify-center gap-1.5 rounded-[24px] border border-sovereign-gold/30 bg-sovereign-gold/5 p-4 text-center md:col-span-1 lg:col-span-2">
              <Banknote className="h-4 w-4 text-sovereign-gold" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                المتاح للسحب
              </span>
              <span className="text-lg font-black text-sovereign-gold">
                {formatDZD(payouts.balance.available)}
              </span>
              <span className="text-[9px] font-bold text-white/35">
                من مكتسب {formatDZD(payouts.balance.earned)} − ملتزم {formatDZD(payouts.balance.committed)}
              </span>
            </div>
            {[
              {
                icon: Wallet,
                label: "رصيد المحفظة",
                value: formatDZD(payouts.walletBalance),
              },
              {
                icon: TrendingUp,
                label: "مسحوب فعلاً",
                value: formatDZD(payouts.balance.withdrawn),
              },
              {
                icon: ClipboardList,
                label: "طلبات معلّقة",
                value: `${payouts.balance.pendingRequests}`,
              },
            ].map((s) => (
              <div
                key={s.label}
                className="flex flex-col items-center gap-1.5 rounded-[24px] border border-white/10 bg-white/[0.03] p-4 text-center"
              >
                <s.icon className="h-4 w-4 text-sovereign-gold" />
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                  {s.label}
                </span>
                <span className="text-sm font-black text-white">{s.value}</span>
              </div>
            ))}
          </div>

          {/* نموذج طلب السحب */}
          <div className="space-y-3 rounded-[24px] border border-white/10 bg-white/[0.03] p-4">
            <p className="text-[11px] font-black text-white/70">
              طلب سحب جديد
              <span className="me-2 font-bold text-white/35">
                (الحد الأدنى {formatDZD(payouts.minPayout)})
              </span>
            </p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="payout-amount" className="text-[11px] font-black text-white/60">
                  المبلغ (دج)
                </Label>
                <Input
                  id="payout-amount"
                  type="number"
                  dir="ltr"
                  inputMode="numeric"
                  min={payouts.minPayout}
                  max={payouts.maxPayout}
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  aria-label="مبلغ السحب"
                  className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-black text-white/60">طريقة السحب</Label>
                <Select value={payoutMethod} onValueChange={setPayoutMethod} dir="rtl">
                  <SelectTrigger className="h-11 w-full rounded-xl border-white/10 bg-white/5 text-right text-xs text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {payouts.methods.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.labelAr}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="payout-destination" className="text-[11px] font-black text-white/60">
                  رقم الحساب (الوجهة)
                </Label>
                <Input
                  id="payout-destination"
                  dir="ltr"
                  inputMode="numeric"
                  value={payoutDestination}
                  onChange={(e) => setPayoutDestination(e.target.value)}
                  aria-label="رقم حساب وجهة السحب"
                  placeholder="مثال: 00123456789012345678"
                  className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[10px] font-bold text-white/35">
                {PAYOUT_METHOD_HINTS[payoutMethod] ?? "CCP: بين 8 و 20 رقماً"}
              </p>
              <SovereignButton
                variant="primary"
                size="sm"
                disabled={payoutSubmitting || payouts.balance.available < payouts.minPayout}
                isLoading={payoutSubmitting}
                onClick={() => void submitPayout()}
              >
                <Banknote className="h-4 w-4" />
                إرسال طلب السحب
              </SovereignButton>
            </div>
            {payouts.balance.available < payouts.minPayout && (
              <p className="text-[10px] font-bold text-amber-300/70">
                المتاح للسحب حالياً أقل من الحد الأدنى — أكمل طلبات مؤكدة لرفع رصيدك المكتسب.
              </p>
            )}
          </div>

          {/* سجل طلباتي */}
          {payouts.requests.length === 0 ? (
            <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
              لا طلبات سحب بعد — أرباحك المكتسبة من تحرير الضمان تظهر كمتاح للسحب هنا.
            </p>
          ) : (
            <ul className="max-h-96 space-y-2 overflow-y-auto" role="list">
              {payouts.requests.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-white/10 bg-white/[0.03] p-4"
                >
                  <div className="text-right">
                    <p className="text-sm font-black text-sovereign-gold">
                      {formatDZD(r.amount)}
                    </p>
                    <p className="text-[11px] font-bold text-white/40">
                      {r.methodLabelAr}
                      {r.accountNumber && ` · ${r.accountNumber}`}
                    </p>
                    <p className="text-[10px] font-bold text-white/35">
                      {new Date(r.createdAt).toLocaleDateString("ar-DZ")}
                      {r.adminNote && ` · ملاحظة الإدارة: ${r.adminNote}`}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "rounded-full border px-3 py-1 text-[10px] font-black",
                      payoutStatusStyle[r.status] ?? "border-white/20 bg-white/5 text-white/60"
                    )}
                  >
                    {r.statusLabelAr}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="rounded-[24px] border border-white/10 bg-white/[0.03] p-6 text-center text-xs font-bold text-white/40">
          تعذّر تحميل حالة السحب — اضغط تحديث أعلى اللوحة.
        </p>
      )}
    </div>
  );
}

/* ══ وحدة إشراف التقييمات — مُستخرجة (جسر /admin/reviews من القديم) ══════
 * طابور تقييمات منتجات هذا البائع بانتظار الاعتماد؛ الاعتماد/الرفض يُحدّث متوسط المنتج خادمياً.
 * ═══════════════════════════════════════════════════════════════════════════ */
