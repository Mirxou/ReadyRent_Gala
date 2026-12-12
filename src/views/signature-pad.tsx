"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, Eraser, PenLine, ShieldCheck, XCircle } from "lucide-react";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";

/**
 * لوحة التوقيع بالرسم — «المكان المخصص» لتوقيع اليد (استعادة القديم):
 * يرسم المستأجر توقيعه بالفأرة/اللمس داخل لوحة بيضاء بخط أساس رسمي،
 * وتُصدَّر الرسمة PNG مقصوصة الحواشي لتُخزَّن مع التوقيع الإلكتروني
 * (IP + الزمن) وتظهر في وثيقة «إبرام العقد» عند الطباعة.
 */

interface SignaturePadProps {
  contractId: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (dataUrl: string) => void;
}

const CANVAS_W = 820;
const CANVAS_H = 280;
const INK = "#0b1220";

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

export function SignaturePad({ contractId, busy, error, onCancel, onConfirm }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<Pt | null>(null);
  const lastMidRef = useRef<Pt | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [emptyError, setEmptyError] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) paintPaper(ctx);
  }, []);

  // Escape يغلق اللوحة (وصول لوحة المفاتيح)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (CANVAS_W / rect.width),
      y: (e.clientY - rect.top) * (CANVAS_H / rect.height),
    };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    setDrawn(true);
    setEmptyError(false);
    const p = getPos(e);
    lastPtRef.current = p;
    lastMidRef.current = p;
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current || !lastMidRef.current) return;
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
    if (ctx) paintPaper(ctx);
    drawingRef.current = false;
    lastPtRef.current = null;
    lastMidRef.current = null;
    setDrawn(false);
    setEmptyError(false);
  };

  /** تصدير الرسمة مقصوصة الحواشي (فقط ما رُسم) كـ PNG — أو null إن كانت اللوحة فارغة */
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
    const dataUrl = exportTrimmed();
    if (!dataUrl) {
      setEmptyError(true);
      return;
    }
    onConfirm(dataUrl);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="مكان مخصص لرسم توقيع العقد"
      className="no-print fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-sovereign-black/85 p-4 backdrop-blur-sm sm:p-6"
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
              ارسم توقيعك بالفأرة أو باللمس داخل اللوحة؛ يُسجَّل رسمك مع التوثيق
              الإلكتروني (IP + التاريخ) وفق القانون 18-05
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
          <div className="relative rounded-2xl border-2 border-dashed border-white/15 p-1">
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              aria-label="لوحة رسم التوقيع — ارسم توقيعك هنا"
              className="block w-full touch-none cursor-crosshair rounded-xl bg-white"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            />
            {!drawn && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400">
                <PenLine className="h-6 w-6" />
                <p className="mt-2 text-xs font-black tracking-wide">
                  وقّع هنا — ارسم توقيعك داخل اللوحة
                </p>
                <p className="text-[10px]">بالفأرة أو باللمس (أو بالقلم على الجوال)</p>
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
                  ? "ارسم توقيعك داخل اللوحة أولاً قبل اعتماد التوقيع"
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
              اعتماد الرسمة وإبرام العقد
            </SovereignButton>
          </div>

          <p className="flex items-center gap-2 text-[10px] font-bold leading-relaxed text-white/35">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400/60" />
            توقيعك المرسوم باليد + التوثيق الإلكتروني (IP والتاريخ) يُخزَّنان معاً
            في العقد، ويظهران في وثيقة إبرام العقد عند الطباعة.
          </p>
        </div>
      </div>
    </div>
  );
}
