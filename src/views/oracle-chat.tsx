"use client";

import React, { useEffect, useRef, useState } from "react";
import { Sparkles, X, Send, Loader2, MessageSquare } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { apiSend } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** استجابة العرّاف — الجواب أو خطأ الخادم (الخطأ يصل أيضاً عبر r.error) */
interface OracleResponse {
  answer?: string;
  error?: string;
}

/** العرّاف — المستشار الذكي العائم (LLM عبر /api/oracle). */
export function OracleChat({ hint }: { hint?: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "أهلاً بك في فضاء STANDARD السيادي. أنا العرّاف — مستشارك الرقمي في الثقة والمحفظة والحجوزات. كيف أخدمك اليوم؟",
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setInput("");
    setSending(true);
    try {
      const r = await apiSend<OracleResponse>("/api/oracle", "POST", {
        messages: nextMessages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      });
      // فرع status === 0 يحفظ رسالة انقطاع الشبكة الخاصة بالعرّاف
      const shown = r.ok
        ? (r.data?.answer ?? r.data?.error ?? "تعذّر استحضار الجواب — أعد المحاولة بعد لحظات.")
        : r.status === 0
          ? "انقطع الاتصال بالعرّاف — تحقق من الشبكة."
          : r.error;
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          // نظهر رسالة الخادم الفعلية (مثل: "سجّل الدخول لاستدعاء العرّاف" 401)
          // بدل إخفائها خلف رسالة "أعد المحاولة" المضلِّلة للزائر غير المسجل
          content: shown,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {/* الزر العائم */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "إغلاق العرّاف" : "استحضار العرّاف — المستشار الذكي"}
        className={cn(
          "fixed bottom-6 left-6 z-50 flex h-14 w-14 items-center justify-center rounded-full border border-sovereign-gold/40 bg-sovereign-obsidian/95 text-sovereign-gold shadow-[0_0_40px_rgba(197,160,89,0.25)] backdrop-blur-xl transition hover:scale-105",
          open && "scale-95 opacity-90"
        )}
      >
        {open ? <X className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
      </button>

      {/* لوحة المحادثة */}
      {open && (
        <div
          role="dialog"
          aria-label="محادثة العرّاف"
          dir="rtl"
          className="fixed bottom-24 left-6 z-50 flex h-[420px] w-[min(360px,calc(100vw-3rem))] flex-col overflow-hidden rounded-[32px] border border-sovereign-gold/25 bg-sovereign-black/95 shadow-[0_0_60px_rgba(0,0,0,0.7)] backdrop-blur-2xl"
        >
          <header className="flex items-center justify-between border-b border-white/10 bg-sovereign-obsidian/60 px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10">
                <MessageSquare className="h-4 w-4 text-sovereign-gold" />
              </span>
              <div>
                <p className="text-xs font-black text-sovereign-gold">العرّاف السيادي</p>
                <p className="text-[9px] font-bold text-white/40">
                  مستشار رقمي فوري — ذكاء حقيقي
                </p>
              </div>
            </div>
            <button
              onClick={() => setOpen(false)}
              aria-label="إغلاق"
              className="text-white/40 transition hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed",
                  m.role === "user"
                    ? "me-auto border border-sovereign-gold/30 bg-sovereign-gold/10 text-white"
                    : "ms-auto border border-white/10 bg-white/[0.04] text-white/80"
                )}
              >
                {m.content}
              </div>
            ))}
            {sending && (
              <div className="ms-auto flex w-fit items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sovereign-gold" />
                <span className="text-[10px] font-bold text-white/50">
                  يتأمل العرّاف سؤالك...
                </span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {hint && messages.length <= 1 && (
            <p className="px-4 pb-2 text-[10px] font-bold text-white/35">{hint}</p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex items-center gap-2 border-t border-white/10 bg-sovereign-obsidian/60 p-3"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="اسأل عن الثقة، المحفظة، الحجز..."
              className="h-10 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 text-right text-xs text-white placeholder:text-white/25 focus:outline-none focus:ring-1 focus:ring-sovereign-gold/50"
              aria-label="رسالتك للعرّاف"
              disabled={sending}
            />
            <SovereignButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={sending || !input.trim()}
              aria-label="إرسال"
            >
              <Send className="h-4 w-4" />
            </SovereignButton>
          </form>
        </div>
      )}
    </>
  );
}
