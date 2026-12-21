"use client";

// الطعن — انبثاق من DisputeDetailDialog: الحالة المحلية هنا
// (appealReason/appealDesc/appealing)، ويُعرض لصاحب النزاع على ملف محلول/مغلق.

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Flag } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import type { DisputePost } from "./reply-composer";

interface AppealFormProps {
  post: DisputePost;
  onOk: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AppealForm({ post, onOk, onError }: AppealFormProps) {
  const [appealReason, setAppealReason] = useState("");
  const [appealDesc, setAppealDesc] = useState("");
  const [appealing, setAppealing] = useState(false);

  const doAppeal = async () => {
    const reason = appealReason.trim();
    if (!reason) {
      onError("سبب الطعن مطلوب");
      return;
    }
    setAppealing(true);
    await post(
      "/appeal",
      { reason, description: appealDesc.trim() || undefined },
      () => {
        setAppealReason("");
        setAppealDesc("");
        onOk("قُدّم طعنك — عاد ملف النزاع للمراجعة بحالة «استئناف»");
      }
    );
    setAppealing(false);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4">
      <h4 className="flex items-center gap-2 text-xs font-black text-amber-300">
        <Flag className="h-4 w-4" />
        تقديم طعن على الحكم — حق صاحب النزاع
      </h4>
      <Input
        value={appealReason}
        onChange={(e) => setAppealReason(e.target.value)}
        maxLength={500}
        placeholder="سبب الطعن (مطلوب)"
        className="h-11 rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
      />
      <Textarea
        value={appealDesc}
        onChange={(e) => setAppealDesc(e.target.value)}
        rows={2}
        maxLength={2000}
        placeholder="تفاصيل إضافية داعمة للطعن (اختياري)"
        className="rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
      />
      <SovereignButton
        variant="secondary"
        size="sm"
        onClick={doAppeal}
        disabled={appealing || !appealReason.trim()}
        isLoading={appealing}
      >
        <Flag className="h-3.5 w-3.5" />
        تقديم الطعن
      </SovereignButton>
    </div>
  );
}
