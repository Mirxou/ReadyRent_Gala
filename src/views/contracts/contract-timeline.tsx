"use client";

import React, { useMemo } from "react";
import {
  FileText,
  PenLine,
  Lock,
  CheckCircle2,
  Unlock,
  ShieldAlert,
  Gavel,
  AlertTriangle,
  Clock,
  Link2,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import type { ContractDetail } from "../types";

/**
 * مسار العقد الزمني — نقل حرفي لتصميم القديم (ContractTimeline)
 * بخمسة مراحل رئيسية + مسار استثنائي (نزاع/إلغاء)، بمواد sovereign.
 */

interface Phase {
  id: string;
  label: string;
  sublabel: string;
  icon: React.ElementType;
  dotColor: string;
  textColor: string;
}

const CONTRACT_PHASES: Phase[] = [
  {
    id: "created",
    label: "إنشاء العقد",
    sublabel: "توليد النسخة المشفرة",
    icon: FileText,
    dotColor: "bg-white/25",
    textColor: "text-white/80",
  },
  {
    id: "renter_signed",
    label: "توقيع المستأجر",
    sublabel: "التحقق من الهوية الرقمية",
    icon: PenLine,
    dotColor: "bg-amber-500",
    textColor: "text-amber-300",
  },
  {
    id: "escrow_locked",
    label: "قفل الضمان المالي",
    sublabel: "الأموال محجوزة في Escrow",
    icon: Lock,
    dotColor: "bg-amber-500",
    textColor: "text-amber-300",
  },
  {
    id: "active",
    label: "العقد ساري",
    sublabel: "فترة الإيجار النشطة",
    icon: CheckCircle2,
    dotColor: "bg-emerald-500",
    textColor: "text-emerald-300",
  },
  {
    id: "completed",
    label: "اكتمال العقد",
    sublabel: "تحرير الضمان وإغلاق الملف",
    icon: Unlock,
    dotColor: "bg-emerald-600",
    textColor: "text-emerald-300",
  },
];

const BRANCH_PHASES: Record<string, { label: string; sublabel: string; icon: React.ElementType; color: string }> = {
  disputed: {
    label: "نزاع مفتوح",
    sublabel: "قيد النظر القضائي",
    icon: ShieldAlert,
    color: "text-orange-400",
  },
  judged: {
    label: "صدر الحكم",
    sublabel: "تطبيق حكم المحكمة",
    icon: Gavel,
    color: "text-red-400",
  },
  void: {
    label: "عقد ملغى",
    sublabel: "تم الإلغاء قبل الاكتمال",
    icon: AlertTriangle,
    color: "text-red-400",
  },
};

function deriveActivePhaseIndex(contract: ContractDetail): number {
  const status = contract.status;
  if (status === "void" || status === "expired") return -2;
  if (status === "finalized") return 4;
  if (contract.status === "signed") return 2;
  if (contract.signedAt) return 1;
  return 0;
}

function TimelineNode({
  phase,
  index,
  activeIndex,
  timestamp,
  hash,
}: {
  phase: Phase;
  index: number;
  activeIndex: number;
  timestamp?: string;
  hash?: string;
}) {
  const isDone = index < activeIndex;
  const isActive = index === activeIndex;
  const isPending = index > activeIndex;
  const Icon = phase.icon;

  const statusLabel = isDone ? "مكتملة" : isActive ? "جارية الآن" : "قادمة";

  return (
    <div className="flex gap-4 group" role="listitem" aria-label={`${phase.label} — ${statusLabel}`}>
      <div className="flex flex-col items-center flex-shrink-0">
        <motion.div
          initial={false}
          animate={{ scale: isActive ? [1, 1.12, 1] : 1 }}
          transition={{ duration: 1.8, repeat: isActive ? Infinity : 0, ease: "easeInOut" }}
          className={cn(
            "relative flex h-9 w-9 items-center justify-center rounded-full border-2 transition-all duration-500",
            isDone
              ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-300"
              : isActive
                ? cn(phase.dotColor, "border-sovereign-gold/50 text-white shadow-lg")
                : "border-white/10 bg-white/[0.03] text-white/30"
          )}
        >
          {isDone ? (
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Icon className="relative z-10 h-4 w-4" aria-hidden="true" />
          )}
        </motion.div>
        {index < CONTRACT_PHASES.length - 1 && (
          <div
            className={cn(
              "mt-1 min-h-[32px] w-0.5 flex-1 transition-all duration-700",
              isDone ? "bg-emerald-400/60" : "bg-white/10"
            )}
          />
        )}
      </div>

      <div className="min-w-0 flex-1 pb-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p
              className={cn(
                "text-sm font-black transition-colors",
                isDone
                  ? "text-emerald-300"
                  : isActive
                    ? phase.textColor
                    : "text-white/35"
              )}
            >
              {phase.label}
            </p>
            <p className={cn("mt-0.5 text-xs", isPending ? "text-white/25" : "text-white/40")}>
              {phase.sublabel}
            </p>
          </div>

          {timestamp && !isPending && (
            <span className="flex-shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-white/45">
              {new Date(timestamp).toLocaleDateString("ar-DZ")}
            </span>
          )}
          {isPending && (
            <span className="flex flex-shrink-0 items-center gap-1 text-[10px] text-white/25">
              <Clock className="h-3 w-3" /> قادم
            </span>
          )}
        </div>

        {hash && !isPending && (
          <div className="mt-1.5 flex items-center gap-1 text-[9px] font-mono text-sovereign-gold/50">
            <Link2 className="h-2.5 w-2.5 flex-shrink-0" />
            <span className="truncate" dir="ltr">{hash.slice(0, 24)}…</span>
          </div>
        )}

        {isActive && (
          <motion.div
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10 px-2.5 py-1"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sovereign-gold" />
            <span className="text-[10px] font-black text-sovereign-gold">المرحلة الحالية</span>
          </motion.div>
        )}
      </div>
    </div>
  );
}

interface ContractTimelineProps {
  contract: ContractDetail;
}

export function ContractTimeline({ contract }: ContractTimelineProps) {
  const activeIndex = useMemo(() => deriveActivePhaseIndex(contract), [contract]);

  const timestamps: Record<string, string | undefined> = {
    created: contract.createdAt,
    renter_signed: contract.signedAt ?? undefined,
    escrow_locked: contract.status === "signed" || contract.status === "finalized" ? contract.signedAt ?? undefined : undefined,
    active: contract.status === "finalized" ? contract.signedAt ?? undefined : undefined,
    completed: contract.status === "finalized" ? contract.signedAt ?? undefined : undefined,
  };

  const hashes: Record<string, string | undefined> = {
    created: contract.contractHash ?? undefined,
  };

  const isVoid = contract.status === "void" || contract.status === "expired";
  const isDisputed = contract.status === "disputed";
  const branch = isVoid ? BRANCH_PHASES.void : isDisputed ? BRANCH_PHASES.disputed : BRANCH_PHASES.judged;
  const BranchIcon = branch.icon;

  return (
    <div className="rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-6">
      <h3 className="mb-6 flex items-center gap-2 text-base font-black text-white/85">
        <FileText className="h-4 w-4 text-sovereign-gold" />
        مسار العقد الزمني
      </h3>

      <div className="relative" role="list" aria-label="مراحل العقد">
        {CONTRACT_PHASES.map((phase, i) => (
          <TimelineNode
            key={phase.id}
            phase={phase}
            index={i}
            activeIndex={activeIndex >= 0 ? activeIndex : 0}
            timestamp={timestamps[phase.id]}
            hash={hashes[phase.id]}
          />
        ))}
      </div>

      {(isVoid || isDisputed) && (
        <div className="mt-2 border-t border-dashed border-white/10 pt-4">
          <p className="mb-3 text-xs font-black uppercase tracking-widest text-white/30">مسار استثنائي</p>
          <div className="flex gap-4">
            <div className="flex flex-shrink-0 flex-col items-center">
              <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-red-400/40 bg-red-500/20 text-red-300">
                <BranchIcon className="h-4 w-4" />
              </div>
            </div>
            <div>
              <p className={cn("text-sm font-black", branch.color)}>{branch.label}</p>
              <p className="text-xs text-white/40">{branch.sublabel}</p>
            </div>
          </div>
        </div>
      )}

      <div className="mt-6 border-t border-white/5 pt-4">
        <p dir="ltr" className="text-center font-mono text-[9px] uppercase tracking-widest text-white/20">
          Contract Hash: {contract.contractHash?.slice(0, 32) ?? "N/A"}…
        </p>
      </div>
    </div>
  );
}
