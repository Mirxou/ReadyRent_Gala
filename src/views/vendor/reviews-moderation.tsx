"use client";

// إشراف التقييمات — انبثاق من vendor-view: جلبها وحالتها وإجراءاتها هنا.

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, RefreshCw, Star, XCircle } from "lucide-react";

export function ReviewsModeration({ refreshKey }: { refreshKey: number }) {
  const [pendingReviews, setPendingReviews] = useState<
    { id: string; reviewerName: string | null; rating: number; comment: string | null; createdAt: string; productName: string }[]
  >([]);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);
  const [reviewsFlash, setReviewsFlash] = useState<string | null>(null);

  const loadPendingReviews = useCallback(() => {
    fetch("/api/reviews?status=pending")
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error ?? "خطأ");
        setPendingReviews(payload.reviews ?? []);
      })
      .catch(() => {
        setPendingReviews([]);
      })
      .finally(() => {
        setReviewsLoading(false);
      });
  }, []);

  useEffect(() => {
    loadPendingReviews();
  }, [loadPendingReviews, refreshKey]);

  const moderateReview = async (reviewId: string, action: "approve" | "reject") => {
    setReviewBusyId(reviewId);
    try {
      const res = await fetch(`/api/reviews/${reviewId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "تعذّر تنفيذ الإجراء");
      setPendingReviews((prev) => prev.filter((r) => r.id !== reviewId));
      setReviewsFlash(
        action === "approve"
          ? "اُعتمد التقييم — سيظهر على صفحة المنتج وأُعيد حساب المتوسط."
          : "رُفض التقييم — لن يظهر للعملاء."
      );
    } catch (e) {
      setReviewsFlash(e instanceof Error ? e.message : "تعذّر تنفيذ الإجراء");
    } finally {
      setReviewBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      <h2 className="flex items-center gap-3 text-lg font-black text-white">
        <Star className="h-5 w-5 text-sovereign-gold" />
        تقييمات بانتظار الاعتماد
        <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white/60">
          {pendingReviews.length}
        </span>
      </h2>
      <p className="text-[11px] font-bold leading-relaxed text-white/40">
        تقييمات مستأجرين حقيقيين بعد إيجار مكتمل — اعتمدها لتظهر على صفحة المنتج
        ويُعاد حساب المتوسط، أو ارفضها إن كانت مخالفة.
      </p>

      {reviewsFlash && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <p className="text-xs font-bold text-emerald-300">{reviewsFlash}</p>
        </div>
      )}

      {reviewsLoading ? (
        <div className="flex items-center justify-center gap-3 rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-8">
          <RefreshCw className="h-5 w-5 animate-spin text-sovereign-gold" />
          <span className="text-xs font-bold text-white/50">جارٍ تحميل الطابور…</span>
        </div>
      ) : pendingReviews.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[24px] border border-white/10 bg-white/[0.02] p-8 text-center">
          <CheckCircle2 className="h-8 w-8 text-emerald-400/50" />
          <p className="text-sm font-bold text-white/60">لا توجد تقييمات بانتظار الاعتماد</p>
        </div>
      ) : (
        <ul className="max-h-96 space-y-3 overflow-y-auto ps-1">
          {pendingReviews.map((r) => (
            <li
              key={r.id}
              className="rounded-[24px] border border-white/10 bg-sovereign-obsidian/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-black text-white/85">
                  {r.reviewerName ?? "مستأجر"}
                  <span className="text-white/35"> على «{r.productName}»</span>
                </p>
                <div className="flex items-center gap-0.5" aria-label={`تقييم ${r.rating} من 5`}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={
                        s <= r.rating
                          ? "h-3.5 w-3.5 fill-sovereign-gold text-sovereign-gold"
                          : "h-3.5 w-3.5 text-white/20"
                      }
                    />
                  ))}
                </div>
              </div>
              {r.comment && (
                <p className="mt-2 text-[11px] font-bold leading-relaxed text-white/60">
                  {r.comment}
                </p>
              )}
              <p className="mt-1 text-[9px] font-bold text-white/30">
                {new Date(r.createdAt).toLocaleString("ar-DZ")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => void moderateReview(r.id, "approve")}
                  disabled={reviewBusyId === r.id}
                  className="flex min-h-11 items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-5 text-[11px] font-black text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  {reviewBusyId === r.id ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  اعتماد ونشر
                </button>
                <button
                  onClick={() => void moderateReview(r.id, "reject")}
                  disabled={reviewBusyId === r.id}
                  className="flex min-h-11 items-center gap-2 rounded-full border border-red-400/40 bg-red-500/10 px-5 text-[11px] font-black text-red-300 transition hover:bg-red-500/20 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  رفض
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

