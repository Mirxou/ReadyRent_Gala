"use client";

// مرسل الرد — انبثاق من DisputeDetailDialog (نمط admin panels):
// الحالة المحلية هنا (reply/replying)، والتنسيق يبقى بالحوار عبر post.

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Send } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";

export type DisputePost = (
  path: string,
  payload: Record<string, unknown>,
  onDone: () => void
) => Promise<void>;

interface ReplyComposerProps {
  post: DisputePost;
  detailId: string;
  onOk: (msg: string) => void;
  onError: (msg: string) => void;
}

export function ReplyComposer({ post, detailId, onOk, onError }: ReplyComposerProps) {
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);

  const sendReply = async () => {
    const content = reply.trim();
    if (!content) {
      onError("محتوى الرسالة مطلوب");
      return;
    }
    setReplying(true);
    await post("/messages", { content }, () => {
      setReply("");
      onOk("أُرسلت رسالتك إلى ملف النزاع");
    });
    setReplying(false);
  };

  return (
    <div className="space-y-2">
      <Label
        htmlFor={`reply-${detailId}`}
        className="text-[11px] font-black text-white/60"
      >
        الرد على ملف النزاع
      </Label>
      <Textarea
        id={`reply-${detailId}`}
        rows={2}
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        maxLength={2000}
        placeholder="اكتب ردك أو توضيحك لوسيط العدالة..."
        className="rounded-2xl border-white/10 bg-white/5 text-right text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
      />
      <SovereignButton
        variant="primary"
        size="sm"
        onClick={sendReply}
        disabled={replying || !reply.trim()}
        isLoading={replying}
      >
        <Send className="h-3.5 w-3.5" />
        إرسال الرد
      </SovereignButton>
    </div>
  );
}
