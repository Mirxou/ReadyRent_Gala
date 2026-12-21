"use client";

// الفصل الإداري — انبثاق من DisputeDetailDialog: الحالة المحلية هنا
// (resolution/resolveNote/resolving)، ويُعرض فقط حين يسمح الدور والحالة.

import { useState } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Gavel } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import type { DisputePost } from "./reply-composer";

interface AdminResolutionProps {
  post: DisputePost;
  onOk: (msg: string) => void;
}

export function AdminResolution({ post, onOk }: AdminResolutionProps) {
  const [resolution, setResolution] = useState("approved");
  const [resolveNote, setResolveNote] = useState("");
  const [resolving, setResolving] = useState(false);

  const doResolve = async () => {
    setResolving(true);
    await post(
      "/resolve",
      { resolution, note: resolveNote.trim() || undefined },
      () => {
        setResolveNote("");
        onOk(
          resolution === "approved"
            ? "تم الفصل في النزاع — ادعاء المستأجر مقبول"
            : "تم الفصل في النزاع — الادعاء مرفوض"
        );
      }
    );
    setResolving(false);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/5 p-4">
      <h4 className="flex items-center gap-2 text-xs font-black text-sovereign-gold">
        <Gavel className="h-4 w-4" />
        الفصل في النزاع — صلاحية الإدارة
      </h4>
      <Select value={resolution} onValueChange={setResolution} dir="rtl">
        <SelectTrigger className="h-11 w-full rounded-2xl border-white/10 bg-white/5 text-right text-xs text-white">
          <SelectValue />
        </SelectTrigger>
        <SelectContent dir="rtl">
          <SelectItem value="approved">قبول ادعاء المستأجر</SelectItem>
          <SelectItem value="rejected">رفض الادعاء</SelectItem>
        </SelectContent>
      </Select>
      <Input
        value={resolveNote}
        onChange={(e) => setResolveNote(e.target.value)}
        maxLength={500}
        placeholder="سبب الفصل (اختياري — يظهر للطرفين)"
        className="h-11 rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
      />
      <SovereignButton
        variant="primary"
        size="sm"
        onClick={doResolve}
        disabled={resolving}
        isLoading={resolving}
      >
        <Gavel className="h-3.5 w-3.5" />
        إصدار الحكم
      </SovereignButton>
    </div>
  );
}
