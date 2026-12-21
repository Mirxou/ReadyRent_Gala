"use client";

// لوحة سجل المستخدمين — انبثاق من system-view (نمط kyb-panel):
// العرض هنا، التنسيق والجلب في AdminSections (منسق الأقسام).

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
import { Search, ShieldCheck, UserCog } from "lucide-react";
import { ROLE_LABELS_AR as ROLE_LABELS } from "@/lib/status-labels";
import { formatDZD } from "@/lib/payments/dzd";
import { cn } from "@/lib/utils";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";

export interface AdminUserRow {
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

const userDisplayName = (u: AdminUserRow) =>
  u.username || [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email;

interface UsersPanelProps {
  users: AdminUserRow[];
  usersTotal: number;
  queryInput: string;
  onQueryChange: (value: string) => void;
  roleFilter: string;
  onRoleFilterChange: (value: string) => void;
  isAdmin: boolean;
  busyUserId: string | null;
  currentUserId: string | null;
  onPatchUser: (u: AdminUserRow, payload: Record<string, unknown>, describe: string) => void;
}

export function UsersPanel({
  users,
  usersTotal,
  queryInput,
  onQueryChange,
  roleFilter,
  onRoleFilterChange,
  isAdmin,
  busyUserId,
  currentUserId,
  onPatchUser,
}: UsersPanelProps) {
  return (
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
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="بحث بالبريد أو الاسم…"
              aria-label="بحث في المستخدمين"
              className="h-10 w-56 rounded-2xl border-white/10 bg-white/5 pe-9 text-xs text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
            />
          </div>
          <Select value={roleFilter} onValueChange={onRoleFilterChange}>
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
                          onPatchUser(
                            u,
                            { role: v },
                            `تم تحديث دور ${userDisplayName(u)} إلى «${
                              ROLE_LABELS[v] ?? v
                            }»`
                          )
                        }
                        disabled={busyUserId !== null || u.id === currentUserId}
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
                          onPatchUser(
                            u,
                            { isActive: v },
                            v
                              ? `تم تنشيط حساب ${userDisplayName(u)}`
                              : `تم تعطيل حساب ${userDisplayName(u)}`
                          )
                        }
                        disabled={busyUserId !== null || u.id === currentUserId}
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
  );
}
