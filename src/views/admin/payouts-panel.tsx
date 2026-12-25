"use client";

// لوحة طابور طلبات السحب — انبثاق من system-view (نمط kyb-panel).

import { Input } from "@/components/ui/input";
import { Banknote } from "lucide-react";
import { PAYOUT_STATUS_LABELS_AR as PAYOUT_STATUS_LABELS } from "@/lib/status-labels";
import { formatDZD } from "@/lib/payments/dzd";
import { cn } from "@/lib/utils";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";

export interface AdminPayoutRow {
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

interface AdminPayoutsPanelProps {
  payouts: AdminPayoutRow[];
  payoutsPending: { count: number; amount: number };
  payoutNotes: Record<string, string>;
  onNoteChange: (id: string, value: string) => void;
  isAdmin: boolean;
  busyPayoutId: string | null;
  onAction: (id: string, action: "approve" | "reject") => void;
}

export function AdminPayoutsPanel({
  payouts,
  payoutsPending,
  payoutNotes,
  onNoteChange,
  isAdmin,
  busyPayoutId,
  onAction,
}: AdminPayoutsPanelProps) {
  return (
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
                    onChange={(e) => onNoteChange(r.id, e.target.value)}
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
                      onClick={() => onAction(r.id, "approve")}
                    >
                      موافقة
                    </SovereignButton>
                  )}
                  <SovereignButton
                    variant="danger"
                    size="sm"
                    disabled={busyPayoutId !== null}
                    isLoading={busyPayoutId === r.id}
                    onClick={() => onAction(r.id, "reject")}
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
  );
}
