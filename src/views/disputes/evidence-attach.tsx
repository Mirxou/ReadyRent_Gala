"use client";

// إرفاق الدليل — انبثاق من DisputeDetailDialog: الحالة المحلية هنا
// (evFile/evNote/uploading + حد 5MB)، والتنسيق عبر post.

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Paperclip } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import type { DisputePost } from "./reply-composer";

const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;

interface EvidenceAttachProps {
  post: DisputePost;
  onOk: (msg: string) => void;
  onError: (msg: string) => void;
}

export function EvidenceAttach({ post, onOk, onError }: EvidenceAttachProps) {
  const [evFile, setEvFile] = useState<File | null>(null);
  const [evNote, setEvNote] = useState("");
  const [uploading, setUploading] = useState(false);

  const uploadEvidence = async () => {
    if (!evFile) {
      onError("اختر ملف الدليل أولاً");
      return;
    }
    if (evFile.size > MAX_EVIDENCE_BYTES) {
      onError("حجم الدليل يتجاوز 5 ميجابايت");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("read"));
        reader.readAsDataURL(evFile);
      });
      await post(
        "/evidence",
        {
          fileName: evFile.name,
          dataUrl,
          note: evNote.trim() || undefined,
        },
        () => {
          setEvFile(null);
          setEvNote("");
          onOk("أُرفق الدليل بملف النزاع");
        }
      );
    } catch {
      onError("تعذّرت قراءة الملف — حاول مجدداً");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2 rounded-2xl border border-dashed border-white/15 p-4">
      <Label className="flex items-center gap-1.5 text-[11px] font-black text-white/60">
        <Paperclip className="h-3 w-3 text-sovereign-gold" />
        إرفاق دليل (صورة أو فيديو MP4 — 5 ميجابايت كحد أقصى)
      </Label>
      <Input
        type="file"
        accept="image/*,video/mp4"
        aria-label="اختيار ملف الدليل"
        onChange={(e) => setEvFile(e.target.files?.[0] ?? null)}
        className="h-11 rounded-2xl border-white/10 bg-white/5 text-xs text-white/70 file:ms-3 file:rounded-full file:border-0 file:bg-sovereign-gold/15 file:px-3 file:py-1 file:text-[10px] file:font-bold file:text-sovereign-gold"
      />
      <Input
        value={evNote}
        onChange={(e) => setEvNote(e.target.value)}
        maxLength={500}
        placeholder="ملاحظة على الدليل (اختياري)"
        className="h-11 rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
      />
      <SovereignButton
        variant="secondary"
        size="sm"
        onClick={uploadEvidence}
        disabled={uploading || !evFile}
        isLoading={uploading}
      >
        <Paperclip className="h-3.5 w-3.5" />
        إرفاق الدليل بالملف
      </SovereignButton>
    </div>
  );
}
