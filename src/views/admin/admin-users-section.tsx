// ═══════════════════════════════════════════════════════════════
// قسم المستخدمين الإداري — نطاق users بمالكه الكامل: الجلب + البحث
// المُؤجّل + المرشّح + النسخة + الانشغال + patchUser + الإشعار العابر.
// قسم مستقل في المنسّق الرقيق AdminSections (system-view).
// ═══════════════════════════════════════════════════════════════

"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet, apiSend } from "@/lib/api-client";
import { isStaff } from "@/lib/roles";
import { AdminUserRow, UsersPanel } from "./users-panel";

export function AdminUsersSection({
  me,
  refreshKey,
}: {
  me: { id: string; role: string };
  refreshKey: number;
}) {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [queryInput, setQueryInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [usersVersion, setUsersVersion] = useState(0);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // ── ترجمة البحث (تقليص الطلبات أثناء الكتابة) ──
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(queryInput), 400);
    return () => clearTimeout(t);
  }, [queryInput]);

  const urlDeps = [me, refreshKey, usersVersion, debouncedQuery, roleFilter] as const;
  useEffect(() => {
    if (!isStaff(urlDeps[0].role)) return;
    let alive = true;
    const run = async () => {
      await Promise.resolve();
      if (!alive) return;
      setLoading(true);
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
          setError(null);
        })
        .catch((e) => {
          if (alive)
            setError(
              e instanceof Error && e.message ? e.message : "تعذّر تحميل المستخدمين — حاول مجدداً"
            );
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    };
    void run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, urlDeps);

  // ── تأكيد عابر يختفي بعد 4 ثوانٍ ──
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
    setError(null);
    try {
      const r = await apiSend<unknown>(`/api/admin/users/${u.id}`, "PATCH", payload);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setNotice(describe);
      setUsersVersion((v) => v + 1);
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <>
      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-3 rounded-2xl border border-green-500/30 bg-green-500/10 p-4">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-green-400" />
          <p className="text-xs font-bold text-green-300">{notice}</p>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-64 rounded-[32px] bg-white/5" />
      ) : (
        <UsersPanel
          users={users}
          usersTotal={usersTotal}
          queryInput={queryInput}
          onQueryChange={setQueryInput}
          roleFilter={roleFilter}
          onRoleFilterChange={setRoleFilter}
          isAdmin={me.role === "admin"}
          busyUserId={busyUserId}
          currentUserId={me.id}
          onPatchUser={patchUser}
        />
      )}
    </>
  );
}
