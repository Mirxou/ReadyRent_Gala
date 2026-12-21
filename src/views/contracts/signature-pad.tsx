"use client";

import React, { useEffect, useRef, useState } from "react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { AlertCircle, Eraser, Keyboard, PenLine, ShieldCheck, XCircle } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";

/**
 * إبرام العقد — لوحة التوقيع بالطريقتين معًا (طلب صريح):
 *   1) «رسم باليد»: يرسم المستأجر توقيعه بالفأرة/اللمس داخل لوحة بيضاء
 *      بخط أساس رسمي (استعادة القديم حرفيًا).
 *   2) «توقيع حقيقي مكتوب»: يكتب المستأجر اسمه كاملاً ويُصاغ بخط
 *      انسيابي (cursive) داخل نفس اللوحة البيضاء — توقيع حقيقي مكتوب.
 * كلاهما يُصدَّر PNG مقصوص الحواشي ويُخزَّن مع التوثيق الإلكتروني
 * (IP + الزمن) ويظهر في وثيقة «إبرام العقد» عند الطباعة.
 */

export interface SignaturePadResult {
  image: string;
  type: "drawn" | "typed";
  typedName?: string;
}

interface SignaturePadProps {
  contractId: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (result: SignaturePadResult) => void;
}

const CANVAS_W = 820;
const CANVAS_H = 280;
const INK = "#0b1220";
/** خط التوقيع الانسيابي للوضع المكتوب — سلسلة احتياطية واسعة الدعم */
const SIGN_FONT = `italic 900 96px "Segoe Script", "Bradley Hand", "Dancing Script", "Brush Script MT", cursive`;

type Pt = { x: number; y: number };

function paintPaper(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  // خط الأساس المتقطع — مكان مخصص للتوقيع كالوثائق الورقية
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([7, 9]);
  ctx.beginPath();
  ctx.moveTo(24, CANVAS_H - 46);
  ctx.lineTo(CANVAS_W - 24, CANVAS_H - 46);
  ctx.stroke();
  ctx.setLineDash([]);
  // إعدادات قلم الحبر (تُعاد بعد كل مسح)
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.75;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

/** رسم الاسم المكتوب بخط انسيابي فوق خط الأساس */
function paintTypedName(ctx: CanvasRenderingContext2D, name: string) {
  paintPaper(ctx);
  const trimmed = name.trim();
  if (!trimmed) return;
  ctx.save();
  ctx.fillStyle = INK;
  ctx.font = SIGN_FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  // منع تجاوز الحواشي: تصغير الخط تلقائيًا للأسماء الطويلة
  let font = SIGN_FONT;
  const maxW = CANVAS_W - 120;
  let size = 96;
  const measure = (): number => {
    ctx.font = font;
    return ctx.measureText(trimmed).width;
  };
  let w = measure();
  while (w > maxW && size > 34) {
    size -= 6;
    font = `italic 900 ${size}px "Segoe Script", "Bradley Hand", "Dancing Script", "Brush Script MT", cursive`;
    w = measure();
  }
  ctx.font = font;
  ctx.fillText(trimmed, CANVAS_W / 2, CANVAS_H - 62);
  ctx.restore();
  // إعادة إعدادات القلم بعد save/restore
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.75;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

export function SignaturePad({ contractId, busy, error, onCancel, onConfirm }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<Pt | null>(null);
  const lastMidRef = useRef<Pt | null>(null);
  const [mode, setMode] = useState<"draw" | "typed">("draw");
  const [drawn, setDrawn] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [emptyError, setEmptyError] = useState(false);

  // لوحة التوقيع حوار ملء الشاشة (z-70) — قفل تمرير الخلفية
  useBodyScrollLock(true);

  // Escape يغلق اللوحة (وصول لوحة المفاتيح)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  // إعداد اللوحة عند التحميل وعند تبديل الوضع
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    if (mode === "typed") {
      paintTypedName(ctx, typedName);
      // تحديث الحالة داخل microtask (قاعدة set-state-in-effect)
      queueMicrotask(() => setDrawn(typedName.trim().length > 0));
    } else {
      paintPaper(ctx);
      queueMicrotask(() => setDrawn(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (CANVAS_W / rect.width),
      y: (e.clientY - rect.top) * (CANVAS_H / rect.height),
    };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== "draw") return; // اللوحة للعرض فقط في الوضع المكتوب
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    setDrawn(true);
    setEmptyError(false);
    const p = getPos(e);
    lastPtRef.current = p;
    lastMidRef.current = p;
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== "draw" || !drawingRef.current || !lastPtRef.current || !lastMidRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = getPos(e);
    const mid = {
      x: (lastPtRef.current.x + p.x) / 2,
      y: (lastPtRef.current.y + p.y) / 2,
    };
    // منحنى تربيعي عبر منتصف المقاطع — انسياب حبر كالتوقيع الحقيقي
    ctx.beginPath();
    ctx.moveTo(lastMidRef.current.x, lastMidRef.current.y);
    ctx.quadraticCurveTo(lastPtRef.current.x, lastPtRef.current.y, mid.x, mid.y);
    ctx.stroke();
    lastPtRef.current = p;
    lastMidRef.current = mid;
  };

  const up = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
    lastMidRef.current = null;
  };

  const clear = () => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    if (mode === "typed") {
      setTypedName("");
      paintTypedName(ctx, "");
    } else {
      paintPaper(ctx);
    }
    drawingRef.current = false;
    lastPtRef.current = null;
    lastMidRef.current = null;
    setDrawn(false);
    setEmptyError(false);
  };

  /** تحديث الاسم المكتوب وإعادة رسمه فوريًا */
  const onTypeName = (value: string) => {
    setTypedName(value);
    setEmptyError(false);
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) paintTypedName(ctx, value);
  };

  /** تصدير اللوحة مقصوصة الحواشي (فقط ما رُسم/كُتب) كـ PNG — أو null إن كانت فارغة */
  const exportTrimmed = (): string | null => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return null;
    let data: Uint8ClampedArray;
    try {
      data = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
    } catch {
      return null;
    }
    let minX = CANVAS_W;
    let minY = CANVAS_H;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < CANVAS_H; y++) {
      for (let x = 0; x < CANVAS_W; x++) {
        const i = (y * CANVAS_W + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        const blank = a < 8 || (r > 248 && g > 248 && b > 248);
        if (!blank) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0 || maxY < 0) return null;
    const pad = 16;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(CANVAS_W - 1, maxX + pad);
    maxY = Math.min(CANVAS_H - 1, maxY + pad);
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const octx = out.getContext("2d");
    if (!octx) return null;
    octx.fillStyle = "#ffffff";
    octx.fillRect(0, 0, w, h);
    octx.drawImage(canvas, minX, minY, w, h, 0, 0, w, h);
    return out.toDataURL("image/png");
  };

  const confirm = () => {
    if (mode === "typed" && !typedName.trim()) {
      setEmptyError(true);
      return;
    }
    const dataUrl = exportTrimmed();
    if (!dataUrl) {
      setEmptyError(true);
      return;
    }
    onConfirm(
      mode === "typed"
        ? { image: dataUrl, type: "typed", typedName: typedName.trim() }
        : { image: dataUrl, type: "drawn" }
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="مكان مخصص لتوقيع العقد — رسم باليد أو توقيع حقيقي مكتوب"
      className="no-print fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-sovereign-black/85 p-4 pt-site-header backdrop-blur-sm sm:p-6 sm:pt-site-header"
      onClick={onCancel}
    >
      <div
        dir="rtl"
        className="my-8 w-full max-w-2xl rounded-[28px] border border-sovereign-gold/30 bg-sovereign-obsidian/95 text-white shadow-[0_0_60px_rgba(0,0,0,0.7)]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-white/5 p-5">
          <div>
            <h3 className="flex items-center gap-2 text-base font-black text-sovereign-gold">
              <PenLine className="h-4 w-4" />
              إبرام العقد — مكان مخصص لتوقيعك
            </h3>
            <p className="mt-1 text-[10px] font-bold leading-relaxed text-white/40">
              الطريقتان معًا: ارسم توقيعك باليد، أو اكتب اسمك كتوقيع حقيقي انسيابي؛
              يُسجَّل مع التوثيق الإلكتروني (IP + التاريخ) وفق القانون 18-05
            </p>
            <p dir="ltr" className="mt-0.5 text-[9px] font-mono text-white/30">
              contract #{contractId}
            </p>
          </div>
          <button
            onClick={onCancel}
            aria-label="إلغاء التوقيع"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 text-white/50 transition hover:border-sovereign-gold/40 hover:text-sovereign-gold"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-4 p-5">
          {/* مبدّل الطريقتين */}
          <div role="tablist" aria-label="طريقة التوقيع" className="grid grid-cols-2 gap-2">
            <button
              role="tab"
              aria-selected={mode === "draw"}
              onClick={() => setMode("draw")}
              className={cn(
                "flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-[11px] font-black transition",
                mode === "draw"
                  ? "border-sovereign-gold/60 bg-sovereign-gold/15 text-sovereign-gold"
                  : "border-white/10 text-white/50 hover:border-white/25 hover:text-white/80"
              )}
            >
              <PenLine className="h-4 w-4" />
              رسم التوقيع باليد
            </button>
            <button
              role="tab"
              aria-selected={mode === "typed"}
              onClick={() => setMode("typed")}
              className={cn(
                "flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-[11px] font-black transition",
                mode === "typed"
                  ? "border-sovereign-gold/60 bg-sovereign-gold/15 text-sovereign-gold"
                  : "border-white/10 text-white/50 hover:border-white/25 hover:text-white/80"
              )}
            >
              <Keyboard className="h-4 w-4" />
              توقيع حقيقي مكتوب
            </button>
          </div>

          {/* حقل الاسم في وضع الكتابة */}
          {mode === "typed" && (
            <div className="space-y-1.5">
              <label
                htmlFor="typed-signature-name"
                className="text-[10px] font-black uppercase tracking-[0.15em] text-white/55"
              >
                اكتب اسمك الكامل — يُصاغ توقيعًا حقيقيًا بخط انسيابي
              </label>
              <input
                id="typed-signature-name"
                dir="rtl"
                value={typedName}
                maxLength={60}
                onChange={(e) => onTypeName(e.target.value)}
                placeholder="مثال: يوسف بن عامر حمدي"
                className="h-12 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white placeholder:text-white/25 focus:border-sovereign-gold/50 focus:outline-none"
              />
            </div>
          )}

          <div className="relative rounded-2xl border-2 border-dashed border-white/15 p-1">
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              aria-label={
                mode === "draw"
                  ? "لوحة رسم التوقيع — ارسم توقيعك هنا"
                  : "معاينة التوقيع الحقيقي المكتوب"
              }
              className={cn(
                "block w-full touch-none rounded-xl bg-white",
                mode === "draw" ? "cursor-crosshair" : "cursor-default"
              )}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            />
            {!drawn && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400">
                {mode === "draw" ? (
                  <>
                    <PenLine className="h-6 w-6" />
                    <p className="mt-2 text-xs font-black tracking-wide">
                      وقّع هنا — ارسم توقيعك داخل اللوحة
                    </p>
                    <p className="text-[10px]">بالفأرة أو باللمس (أو بالقلم على الجوال)</p>
                  </>
                ) : (
                  <>
                    <Keyboard className="h-6 w-6" />
                    <p className="mt-2 text-xs font-black tracking-wide">
                      اكتب اسمك في الحقل أعلاه — يظهر توقيعك هنا
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          {(emptyError || error) && (
            <div
              role="alert"
              className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-3"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
              <p className="text-xs font-bold text-red-300">
                {emptyError
                  ? mode === "typed"
                    ? "اكتب اسمك الكامل أولاً قبل اعتماد التوقيع"
                    : "ارسم توقيعك داخل اللوحة أولاً قبل اعتماد التوقيع"
                  : error}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <SovereignButton variant="secondary" size="sm" type="button" onClick={clear}>
              <Eraser className="h-4 w-4" />
              مسح وإعادة
            </SovereignButton>
            <SovereignButton
              variant="primary"
              size="md"
              className="flex-1"
              type="button"
              disabled={busy}
              isLoading={busy}
              onClick={confirm}
            >
              <PenLine className="h-4 w-4" />
              {mode === "typed" ? "اعتماد التوقيع المكتوب وإبرام العقد" : "اعتماد الرسمة وإبرام العقد"}
            </SovereignButton>
          </div>

          <p className="flex items-center gap-2 text-[10px] font-bold leading-relaxed text-white/35">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400/60" />
            {mode === "typed"
              ? "توقيعك الحقيقي المكتوب (بالاسم والخط الانسيابي) + التوثيق الإلكتروني (IP والتاريخ) يُخزَّنان معاً في العقد ويظهران في وثيقة الطباعة."
              : "توقيعك المرسوم باليد + التوثيق الإلكتروني (IP والتاريخ) يُخزَّنان معاً في العقد، ويظهران في وثيقة إبرام العقد عند الطباعة."}
          </p>
        </div>
      </div>
    </div>
  );
}
