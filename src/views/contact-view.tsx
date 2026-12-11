"use client";

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Mail, Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { GlassPanel } from "@/shared/components/sovereign/glass-panel";
import { cn } from "@/lib/utils";

/**
 * نموذج التواصل (منقول من _legacy_app/contact/page.tsx).
 * حقول: الاسم، البريد، الموضوع (اختياري)، الرسالة.
 * ترسل POST /api/contact وتُظهر النجاح/الخطأ مضمّناً بالعربية —
 * بعد النجاح تُفرَّغ الحقول ويُستدعى onDone؟() إن مُرِّر.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SUCCESS_TEXT = "وصلت رسالتك — سنرد خلال يوم عمل";

const inputClasses =
  "bg-white/5 border-white/10 text-sovereign-white placeholder:text-white/30 focus:border-sovereign-gold/50 h-12";

export function ContactForm({ onDone }: { onDone?: () => void }) {
  const [form, setForm] = useState({
    name: "",
    email: "",
    subject: "",
    message: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set =
    (field: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
      setError("يرجى ملء جميع الحقول المطلوبة");
      return;
    }
    if (!EMAIL_RE.test(form.email.trim())) {
      setError("يرجى إدخال بريد إلكتروني صحيح");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          subject: form.subject.trim(),
          message: form.message.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(json?.error ?? "حدث خطأ أثناء الإرسال — حاول مجدداً");
      }

      setSuccess(true);
      setForm({ name: "", email: "", subject: "", message: "" });
      onDone?.();
    } catch (err) {
      setSuccess(false);
      setError(
        err instanceof Error && err.message
          ? err.message
          : "خطأ في الاتصال — تحقق من الإنترنت وحاول مجدداً"
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <GlassPanel variant="obsidian" className="!rounded-[32px]">
      <header className="mb-6 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
          <Mail className="h-5 w-5 text-sovereign-gold" />
        </div>
        <h2 className="text-lg font-black tracking-tight text-white">
          أرسل لنا رسالة
        </h2>
      </header>

      <form onSubmit={handleSubmit} className="space-y-5" dir="rtl" noValidate>
        {/* الاسم */}
        <div className="space-y-2">
          <Label className="text-sm font-bold text-sovereign-gold/80">
            الاسم الكامل <span className="text-red-400/70">*</span>
          </Label>
          <Input
            placeholder="أدخل اسمك الكامل"
            value={form.name}
            onChange={set("name")}
            className={inputClasses}
            dir="rtl"
            required
          />
        </div>

        {/* البريد الإلكتروني */}
        <div className="space-y-2">
          <Label className="text-sm font-bold text-sovereign-gold/80">
            البريد الإلكتروني <span className="text-red-400/70">*</span>
          </Label>
          <Input
            type="email"
            placeholder="example@email.com"
            value={form.email}
            onChange={set("email")}
            className={inputClasses}
            dir="ltr"
            required
          />
        </div>

        {/* الموضوع (اختياري) */}
        <div className="space-y-2">
          <Label className="text-sm font-bold text-sovereign-gold/80">
            الموضوع
          </Label>
          <Input
            placeholder="موضوع الرسالة (اختياري)"
            value={form.subject}
            onChange={set("subject")}
            className={inputClasses}
            dir="rtl"
          />
        </div>

        {/* الرسالة */}
        <div className="space-y-2">
          <Label className="text-sm font-bold text-sovereign-gold/80">
            الرسالة <span className="text-red-400/70">*</span>
          </Label>
          <Textarea
            placeholder="اكتب رسالتك هنا..."
            value={form.message}
            onChange={set("message")}
            className={cn(
              "bg-white/5 border-white/10 text-sovereign-white placeholder:text-white/30 focus:border-sovereign-gold/50 min-h-[140px]"
            )}
            dir="rtl"
            required
          />
        </div>

        {/* نجاح / خطأ مضمّن */}
        {success && !error && (
          <div
            className="flex items-center gap-3 rounded-2xl border border-green-500/30 bg-green-500/10 p-4"
            role="status"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-green-400" />
            <p className="text-xs font-bold text-green-300">{SUCCESS_TEXT}</p>
          </div>
        )}
        {error && (
          <div
            className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4"
            role="alert"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <p className="text-xs font-bold text-red-300">{error}</p>
          </div>
        )}

        <SovereignButton
          type="submit"
          variant="primary"
          size="lg"
          isLoading={submitting}
          withShimmer
          className="w-full"
        >
          إرسال الرسالة
          <Send className="h-4 w-4" />
        </SovereignButton>
      </form>
    </GlassPanel>
  );
}
