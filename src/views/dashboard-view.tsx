"use client";

import React from "react";
import {
  Wallet as WalletIcon,
  Gauge,
  ShieldCheck,
  BadgeCheck,
} from "lucide-react";
import { IdentityShield } from "@/shared/components/sovereign/identity-shield";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { SovereignSeal } from "@/shared/components/sovereign/sovereign-seal";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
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
    </div>
  );
}
