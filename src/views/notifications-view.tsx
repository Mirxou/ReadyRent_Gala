"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  CheckCheck,
  Loader2,
  RefreshCw,
  AlertCircle,
  Megaphone,
  ShieldCheck,
  Wallet as WalletIcon,
  CalendarDays,
  Sparkles,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { NotificationItem } from "./types";
import { apiGet, apiSend } from "@/lib/api-client";

const TYPE_ICONS: Record<string, React.ElementType> = {
  booking: CalendarDays,
  trust: ShieldCheck,
  financial: WalletIcon,
  system: Megaphone,
  asset: Sparkles,
};

interface NotificationsViewProps {
  refreshKey: number;
  onUnreadChange?: (n: number) => void;
}

export function NotificationsView({ refreshKey, onUnreadChange }: NotificationsViewProps) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markError, setMarkError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    // نفس نمط الكتالوج المُثبت: إلغاء الطلب السابق قبل الجديد —
    // آخر استجابة فقط تكتب الحالة، وAbortError يُبتلع داخل apiGet
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    apiGet<{ notifications?: NotificationItem[]; unread?: number }>(
      "/api/notifications",
      { signal: ac.signal }
    )
      .then((r) => {
        if (ac.signal.aborted) return;
        if (r.ok) {
          setItems(r.data?.notifications ?? []);
          setError(null);
          onUnreadChange?.(r.data?.unread ?? 0);
        } else {
          setError("تعذّر تحميل الإشعارات — حاول مجدداً");
        }
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
  }, [onUnreadChange]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load, refreshKey]);

  // ── تعليم الكل كمقروء — الصدق أولاً: الشارة لا تُصفَّر إلا بعد تأكيد الخادم ──
  const markAllRead = async () => {
    setMarking(true);
    setMarkError(null);
    try {
      const r = await apiSend("/api/notifications", "POST");
      if (!r.ok) {
        // فشل الخادم/الشبكة: لا تفاؤل صامت — رسالة مرئية والشارة تبقى صدقة
        setMarkError(r.error || "تعذّر تحديث الإشعارات — حاول مجدداً");
        return;
      }
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      onUnreadChange?.(0);
    } finally {
      setMarking(false);
    }
  };

  const unread = items.filter((n) => !n.isRead).length;

  return (
    <section aria-label="الإشعارات" className="w-full max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-3 text-lg font-black text-white">
          <Bell className="h-5 w-5 text-sovereign-gold" />
          الإشعارات
          {unread > 0 && (
            <span className="rounded-full bg-red-500/20 px-3 py-1 text-[11px] font-bold text-red-300">
              {unread} جديدة
            </span>
          )}
        </h2>
        <div className="flex gap-2">
          {unread > 0 && (
            <button
              onClick={markAllRead}
              disabled={marking}
              className="flex min-h-11 items-center gap-2 rounded-full border border-sovereign-gold/40 px-5 text-[11px] font-black text-sovereign-gold transition hover:bg-sovereign-gold/10"
            >
              {marking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" />
              )}
              تعليم الكل كمقروء
            </button>
          )}
          <button
            onClick={() => {
              setLoading(true);
              load();
            }}
            aria-label="تحديث الإشعارات"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-white/50 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {loading && items.length === 0 && (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-[20px] bg-white/10" />
          ))}
        </div>
      )}

      {markError && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-3">
          <p className="text-xs font-bold text-red-300">{markError}</p>
          <button
            onClick={() => setMarkError(null)}
            aria-label="إغلاق رسالة الخطأ"
            className="shrink-0 text-red-300/60 hover:text-red-200"
          >
            <AlertCircle className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-6">
          <AlertCircle className="h-5 w-5 text-red-400" />
          <p className="text-sm font-bold text-red-300">{error}</p>
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-[28px] border border-white/10 bg-white/[0.02] p-12 text-center">
          <Bell className="h-10 w-10 text-sovereign-gold/50" />
          <p className="text-sm font-bold text-white/60">لا توجد إشعارات بعد</p>
        </div>
      )}

      {items.length > 0 && (
        <ul className="max-h-[560px] space-y-2.5 overflow-y-auto ps-1">
          {items.map((n) => {
            const Icon = TYPE_ICONS[n.type] ?? Megaphone;
            return (
              <li
                key={n.id}
                className={cn(
                  "flex items-start gap-4 rounded-[20px] border p-4 transition",
                  n.isRead
                    ? "border-white/5 bg-white/[0.02]"
                    : "border-sovereign-gold/25 bg-sovereign-gold/[0.05]"
                )}
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border",
                    n.isRead
                      ? "border-white/10 bg-white/5 text-white/40"
                      : "border-sovereign-gold/40 bg-sovereign-gold/15 text-sovereign-gold"
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-black text-white/90">
                    {n.title}
                    {!n.isRead && (
                      <span className="me-2 inline-block h-2 w-2 rounded-full bg-sovereign-gold align-middle" />
                    )}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                    {n.message}
                  </p>
                  <p className="mt-1.5 text-[10px] font-bold text-white/25" dir="ltr">
                    {new Date(n.createdAt).toLocaleString("ar-DZ")}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
