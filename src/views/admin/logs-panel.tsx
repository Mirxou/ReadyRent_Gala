"use client";

// لوحة سجل النشاط — انبثاق من system-view (نمط kyb-panel).

import { History } from "lucide-react";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";

export interface AdminLogRow {
  id: string;
  userEmail: string;
  userName: string | null;
  action: string;
  target: string | null;
  description: string;
  ip: string;
  createdAt: string;
}

interface LogsPanelProps {
  logs: AdminLogRow[];
}

export function LogsPanel({ logs }: LogsPanelProps) {
  return (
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
  );
}
