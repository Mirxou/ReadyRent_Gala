"use client";

// لوحة طلبات الحجز (جدول مقتضب) — انبثاق من system-view (نمط kyb-panel).

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ClipboardList } from "lucide-react";
import {
  ESCROW_LABELS_AR as ESCROW_LABELS,
  BOOKING_STATUS_LABELS_AR as STATUS_LABELS,
} from "@/lib/status-labels";
import { formatDZD } from "@/lib/payments/dzd";
import { cn } from "@/lib/utils";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";

export interface AdminBookingRow {
  id: string;
  renter: string;
  productName: string;
  totalPrice: number;
  status: string;
  statusAr: string;
  escrowStatus: string;
  createdAt: string;
}

const STATUS_CHIPS: Record<string, string> = {
  pending: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  confirmed: "border-blue-500/20 bg-blue-500/10 text-blue-400",
  active: "border-emerald-500/20 bg-emerald-500/10 text-emerald-400",
  completed: "border-green-500/20 bg-green-500/10 text-green-400",
  cancelled: "border-red-500/20 bg-red-500/10 text-red-400",
};

interface BookingsPanelProps {
  bookings: AdminBookingRow[];
}

export function BookingsPanel({ bookings }: BookingsPanelProps) {
  return (
    <GlassPanel variant="obsidian" gradientBorder className="rounded-[32px] p-6">
      <h3 className="mb-4 flex items-center gap-2 text-sm font-black text-white">
        <ClipboardList className="h-4 w-4 text-sovereign-gold" />
        طلبات الحجز
        <span className="text-[10px] font-bold text-white/35">
          ({bookings.length})
        </span>
      </h3>
      {bookings.length > 0 ? (
        <div className="max-h-72 overflow-y-auto rounded-2xl border border-white/10">
          <Table>
            <TableHeader>
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                  المستأجر
                </TableHead>
                <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                  المنتج
                </TableHead>
                <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                  الحالة
                </TableHead>
                <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                  الضمان
                </TableHead>
                <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                  المبلغ
                </TableHead>
                <TableHead className="h-9 text-right text-[10px] font-black text-white/40">
                  التاريخ
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bookings.map((b) => (
                <TableRow key={b.id} className="border-white/5 hover:bg-white/[0.02]">
                  <TableCell className="text-right text-[11px] font-bold text-white/80">
                    {b.renter}
                  </TableCell>
                  <TableCell className="text-right text-[11px] font-bold text-white/70">
                    {b.productName}
                  </TableCell>
                  <TableCell className="text-right">
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[10px] font-black",
                        STATUS_CHIPS[b.status] ?? "border-white/10 bg-white/[0.03] text-white/70"
                      )}
                    >
                      {STATUS_LABELS[b.status] ?? b.statusAr}
                    </span>
                  </TableCell>
                  <TableCell className="text-right text-[10px] font-bold text-white/60">
                    {ESCROW_LABELS[b.escrowStatus] ?? b.escrowStatus}
                  </TableCell>
                  <TableCell className="text-right text-[11px] font-black text-sovereign-gold">
                    {formatDZD(b.totalPrice)}
                  </TableCell>
                  <TableCell
                    dir="ltr"
                    className="text-right text-[9px] font-mono text-white/30"
                  >
                    {new Date(b.createdAt).toLocaleDateString("ar-DZ")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="text-center text-[11px] font-bold text-white/35">
          لا حجوزات بعد
        </p>
      )}
    </GlassPanel>
  );
}
