"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Users,
  ShieldCheck,
  Heart,
  TrendingUp,
  Handshake,
  RefreshCw,
  AlertCircle,
  Loader2,
  BadgeCheck,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import { cn } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════════
// الضمان الاجتماعي — منقول من donor (social/page.tsx) إلى نمط
// العرض الذاتي الجلب (useEffect + fetch) بلا react-query:
//   (أ) بطاقة نقاط ثقتي — GET /api/social/score/me (عند 401:
//       تلميح خافت "سجّل الدخول" بدل البطاقة)
//   (ب) نبض المجتمع — GET /api/social/feed: آخر التزكيات بأسماء
//       الأطراف ودرجات ثقتهم وتواريخهم (لا عمود "سبب" في المخطط —
//       يُعرض فعل الضمان التاريخي "ضَمِن لـ…")
//   (ج) الشهادة: زر "اشهد لهذا المستخدم" على كل عنصر خلاصة
//       (للمتزكّى) + نموذج يدوي بمعرّف المستخدم — POST
//       /api/social/vouch/[userId] والأخطاء تُعرض بالعربية سطراً.
// ═══════════════════════════════════════════════════════════════

interface VouchParty {
  id: string;
  name: string;
  username: string | null;
  trustScore: number;
  isVerified: boolean;
}

interface VouchFeedItem {
  id: string;
  createdAt: string;
  userName: string;
  action: string;
  type: string;
  sender: VouchParty;
  receiver: VouchParty;
}

interface FeedData {
  me: { id: string; isVerified: boolean } | null;
  vouchedByMe: string[];
  vouches: VouchFeedItem[];
}

interface SocialScore {
  overallScore: number;
  isVerified: boolean;
  vouchCount: number;
  sentVouchCount: number;
  reviewCount: number;
  avgRating: number;
  components: { verification: number; vouches: number; rating: number; completedBookings?: number };
  tier: string;
  tierLabel: string;
}

const TIER_TONE: Record<string, string> = {
  untrusted: "text-white/60",
  beginner: "text-amber-300",
  trusted: "text-emerald-300",
  highly_trusted: "text-sovereign-gold",
  fully_trusted: "text-sovereign-gold",
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ar-DZ", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** الضمان الاجتماعي: بطاقة نقاطي + نبض المجتمع + الشهادة للمستخدمين. */
export function SocialView() {
  const [feed, setFeed] = useState<FeedData | null>(null);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [score, setScore] = useState<SocialScore | null>(null);
  const [scoreLoading, setScoreLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [scoreError, setScoreError] = useState<string | null>(null);

  const [targetId, setTargetId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [busyVouchId, setBusyVouchId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const loadFeed = useCallback(() => {
    fetch("/api/social/feed")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setFeed(json);
        setFeedError(null);
      })
      .catch(() => setFeedError("تعذّر تحميل نبض المجتمع — حاول مجدداً"))
      .finally(() => setFeedLoading(false));
  }, []);

  const loadScore = useCallback(() => {
    fetch("/api/social/score/me")
      .then(async (res) => {
        if (res.status === 401) {
          // غير مسجّل — تلميح خافت بدل البطاقة
          setNeedsLogin(true);
          setScore(null);
          setScoreError(null);
          return;
        }
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setScore(json);
        setNeedsLogin(false);
        setScoreError(null);
      })
      .catch(() => setScoreError("تعذّر تحميل نقاط الثقة — حاول مجدداً"))
      .finally(() => setScoreLoading(false));
  }, []);

  useEffect(() => {
    loadFeed();
    loadScore();
  }, [loadFeed, loadScore]);

  // الشهادة لمستهدف — مشتركة بين أزرار الخلاصة والنموذج اليدوي
  const vouchFor = useCallback(
    async (receiverId: string): Promise<boolean> => {
      setActionError(null);
      if (!feed?.me) {
        setActionError("سجّل الدخول أولاً للمشاركة في الضمان الاجتماعي");
        return false;
      }
      try {
        const res = await fetch(
          `/api/social/vouch/${encodeURIComponent(receiverId)}`,
          { method: "POST" }
        );
        const payload = await res.json().catch(() => null);
        if (!res.ok) {
          setActionError(payload?.error ?? "تعذّرت الشهادة — حاول مجدداً");
          return false;
        }
        setFlash("تم التصويت لصالح المستخدم بنجاح");
        setTargetId("");
        loadFeed();
        loadScore();
        return true;
      } catch {
        setActionError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
        return false;
      }
    },
    [feed, loadFeed, loadScore]
  );

  const vouchFromFeed = async (receiverId: string) => {
    setBusyVouchId(receiverId);
    await vouchFor(receiverId);
    setBusyVouchId(null);
  };

  const submitManualVouch = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = targetId.trim();
    if (!id) {
      setActionError("أدخل معرّف المستخدم أولاً");
      return;
    }
    setSubmitting(true);
    await vouchFor(id);
    setSubmitting(false);
  };

  const meId = feed?.me?.id ?? null;
  const vouchedSet = feed?.vouchedByMe ?? [];

  return (
    <section
      aria-label="الضمان الاجتماعي"
      className="w-full max-w-5xl space-y-5"
    >
      {/* ── الترويسة ── */}
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Users className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">
              الضمان الاجتماعي
            </h2>
            <p className="text-[11px] font-bold text-white/40">
              نظام الثقة المجتمعي — يضمن المجتمع بعضه البعض، وكل ضمان يبني
              شبكة أمان حقيقية
            </p>
          </div>
        </div>
        <SovereignButton
          variant="ghost"
          size="sm"
          onClick={() => {
            loadFeed();
            loadScore();
          }}
          aria-label="تحديث الضمان الاجتماعي"
        >
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {/* ── (أ) بطاقة نقاطي ── */}
      {scoreLoading && (
        <Skeleton className="h-36 w-full rounded-[32px] bg-white/5" />
      )}

      {!scoreLoading && scoreError && (
        <div className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{scoreError}</p>
        </div>
      )}

      {!scoreLoading && !scoreError && needsLogin && (
        <div className="flex items-center gap-3 rounded-[24px] border border-white/10 bg-white/[0.03] p-4">
          <ShieldCheck className="h-4 w-4 shrink-0 text-white/30" />
          <p className="text-xs font-bold text-white/40">
            سجّل الدخول لعرض نقاط ثقتك ومكوناتها
          </p>
        </div>
      )}

      {!scoreLoading && !scoreError && score && (
        <div className="flex flex-wrap items-center justify-between gap-6 rounded-[32px] border border-sovereign-gold/25 bg-gradient-to-br from-sovereign-obsidian to-sovereign-black p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-sovereign-gold/40 bg-sovereign-gold/10 text-2xl font-black text-sovereign-gold">
              {score.overallScore}
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">
                نقاط ثقتك
              </p>
              <p
                className={cn(
                  "flex items-center gap-1.5 text-sm font-black",
                  TIER_TONE[score.tier] ?? "text-white"
                )}
              >
                {score.isVerified && (
                  <BadgeCheck className="h-4 w-4 text-sovereign-gold" />
                )}
                {score.tierLabel}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="text-center">
              <p className="text-2xl font-black text-sovereign-gold">
                {score.vouchCount}
              </p>
              <p className="text-[10px] font-bold text-white/40">
                تزكية مستلمة
              </p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-black text-sovereign-gold">
                {score.sentVouchCount}
              </p>
              <p className="text-[10px] font-bold text-white/40">
                تزكية مرسلة
              </p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-black text-sovereign-gold">
                {score.reviewCount}
              </p>
              <p className="text-[10px] font-bold text-white/40">تقييم</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-black text-sovereign-gold" dir="ltr">
                {score.avgRating.toFixed(1)}
              </p>
              <p className="text-[10px] font-bold text-white/40">
                متوسط التقييم
              </p>
            </div>
          </div>

          <div className="flex w-full flex-wrap gap-2 border-t border-white/5 pt-4">
            {[
              { label: "التوثيق", value: score.components.verification },
              { label: "التزكيات", value: score.components.vouches },
              { label: "التقييمات", value: score.components.rating },
              { label: "حجوزات مكتملة", value: score.components.completedBookings ?? 0 },
            ].map((c) => (
              <span
                key={c.label}
                className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[10px] font-black text-white/50"
              >
                {c.label}{" "}
                <span className="text-sovereign-gold" dir="ltr">
                  +{c.value}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ── شريط خصائص الضمان (منقول مضغوطاً من صفحة القديم) ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          {
            icon: ShieldCheck,
            title: "ضمان مجتمعي",
            desc: "أعضاء موثّقون يضمنون بعضهم البعض",
          },
          {
            icon: Heart,
            title: "نقاط ثقة",
            desc: "كل شهادة ترفع مصداقية المتزكّى",
          },
          {
            icon: TrendingUp,
            title: "مزايا حصرية",
            desc: "وصول لخدمات مخصّصة بحسب الثقة",
          },
        ].map((f) => (
          <div
            key={f.title}
            className="flex items-center gap-3 rounded-[24px] border border-white/10 bg-white/[0.03] p-4"
          >
            <f.icon className="h-6 w-6 shrink-0 text-sovereign-gold" />
            <div>
              <p className="text-xs font-black text-white">{f.title}</p>
              <p className="text-[10px] font-bold text-white/40">{f.desc}</p>
            </div>
          </div>
        ))}
      </div>

      {flash && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-[24px] border border-emerald-500/30 bg-emerald-500/10 p-4"
        >
          <p className="text-xs font-bold text-emerald-300">{flash}</p>
          <button
            onClick={() => setFlash(null)}
            aria-label="إغلاق"
            className="text-emerald-300/60 hover:text-emerald-200"
          >
            ✕
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-[24px] border border-red-500/30 bg-red-500/10 p-4"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{actionError}</p>
        </div>
      )}

      {/* ── (ب) نبض المجتمع ── */}
      <div className="rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-5">
        <h3 className="mb-4 flex items-center gap-2 text-sm font-black text-white/80">
          <Users className="h-4 w-4 text-sovereign-gold" />
          نبض المجتمع
        </h3>

        {feedLoading && (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-2xl bg-white/5" />
            ))}
          </div>
        )}

        {!feedLoading && feedError && (
          <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <p className="text-xs font-bold text-red-300">{feedError}</p>
          </div>
        )}

        {!feedLoading && !feedError && feed && feed.vouches.length === 0 && (
          <p className="py-8 text-center text-xs font-bold text-white/40">
            لا توجد أنشطة مجتمعية حتى الآن — كن أول من يضمن عضواً ويبني شبكة
            الثقة
          </p>
        )}

        {!feedLoading && !feedError && feed && feed.vouches.length > 0 && (
          <ul className="space-y-3">
            {feed.vouches.map((item) => {
              const isSelf = meId === item.receiver.id;
              const alreadyVouched = vouchedSet.includes(item.receiver.id);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/5 bg-white/[0.02] p-4 transition hover:border-sovereign-gold/30"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sovereign-gold/15 text-sm font-black text-sovereign-gold">
                    {item.userName?.charAt(0) || "؟"}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-xs font-black text-white">
                      {item.userName}
                      {item.sender.isVerified && (
                        <BadgeCheck className="h-3.5 w-3.5 text-sovereign-gold" />
                      )}
                      <span className="rounded-full border border-sovereign-gold/20 bg-sovereign-gold/5 px-2 py-0.5 text-[10px] font-black text-sovereign-gold">
                        {item.type === "vouch" ? "تزكية" : "نشاط"}
                      </span>
                    </p>
                    <p className="mt-0.5 truncate text-[11px] font-bold text-white/45">
                      {item.action} · {formatDate(item.createdAt)}
                    </p>
                  </div>

                  <span className="flex shrink-0 items-center gap-1 text-[10px] font-bold text-white/40">
                    <ShieldCheck className="h-3 w-3 text-sovereign-gold/60" />
                    ثقة
                    <span dir="ltr">{item.receiver.trustScore}</span>/100
                  </span>

                  {/* (ج) زر الشهادة للمتزكّى — يختفي لنفسي ويُقفل لمن وكّدته سابقاً */}
                  <span className="flex shrink-0 items-center">
                    {isSelf ? null : alreadyVouched ? (
                      <span className="flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[10px] font-black text-emerald-300">
                        <BadgeCheck className="h-3 w-3" />
                        تمّت شهادتك
                      </span>
                    ) : (
                      <SovereignButton
                        variant="secondary"
                        size="sm"
                        className="h-10"
                        disabled={busyVouchId === item.receiver.id}
                        onClick={() => void vouchFromFeed(item.receiver.id)}
                        aria-label={`اشهد لـ${item.receiver.name}`}
                      >
                        {busyVouchId === item.receiver.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Handshake className="h-4 w-4" />
                        )}
                        اشهد لهذا المستخدم
                      </SovereignButton>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── (ج) نموذج الشهادة اليدوي بمعرّف المستخدم ── */}
      <div className="rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 p-5">
        <h3 className="mb-1 flex items-center gap-2 text-sm font-black text-white/80">
          <Handshake className="h-4 w-4 text-sovereign-gold" />
          اشهد لمستخدم بمعرّفه
        </h3>
        <p className="mb-4 text-[11px] leading-relaxed text-white/40">
          أدخل معرّف المستخدم (User ID) الذي تريد الضمان له — الشهادة للأعضاء
          الموثّقين فقط، ومرة واحدة لكل مستخدم.
        </p>
        <form onSubmit={submitManualVouch} className="flex flex-wrap gap-2">
          <input
            id="vouch-target"
            type="text"
            dir="ltr"
            value={targetId}
            onChange={(e) => {
              setTargetId(e.target.value);
              setActionError(null);
            }}
            placeholder="cmxxxxxxxx… معرّف المستخدم"
            className="h-11 min-w-0 flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 text-sm text-white placeholder:text-white/25 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sovereign-gold"
          />
          <SovereignButton
            type="submit"
            variant="primary"
            size="sm"
            className="h-11"
            disabled={submitting}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Handshake className="h-4 w-4" />
            )}
            اشهد الآن
          </SovereignButton>
        </form>
      </div>
    </section>
  );
}
