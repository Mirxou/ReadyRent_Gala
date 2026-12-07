"use client";

import React, { useEffect, useState } from "react";
import {
  Newspaper,
  BookOpen,
  Clock,
  PenLine,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";
import type { BlogPostItem } from "./types";

/** مجلة المنصة — المدونة السيادية. */
export function BlogView() {
  const [posts, setPosts] = useState<BlogPostItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/blog")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setPosts(json.posts ?? []);
        setError(null);
      })
      .catch(() => setError("تعذّر تحميل المجلة — حاول مجدداً"))
      .finally(() => setLoading(false));
  }, []);

  const load = () => {
    fetch("/api/blog")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        setPosts(json.posts ?? []);
      })
      .catch(() => setError("تعذّر تحميل المجلة — حاول مجدداً"));
  };

  return (
    <section aria-label="مدونة المنصة" className="w-full max-w-4xl space-y-5">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sovereign-gold/30 bg-sovereign-gold/10">
            <Newspaper className="h-5 w-5 text-sovereign-gold" />
          </div>
          <div>
            <h2 className="text-lg font-black tracking-tight text-white">مجلة STANDARD</h2>
            <p className="text-[11px] font-bold text-white/40">
              رؤى الثقة والتجارة والأزياء الجزائرية
            </p>
          </div>
        </div>
        <SovereignButton variant="ghost" size="sm" onClick={load} aria-label="تحديث المجلة">
          <RefreshCw className="h-4 w-4" />
          تحديث
        </SovereignButton>
      </header>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <p className="text-xs font-bold text-red-300">{error}</p>
        </div>
      )}

      {loading && (
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 rounded-[28px] bg-white/5" />
          ))}
        </div>
      )}

      {!loading && posts && posts.length === 0 && (
        <p className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-xs font-bold text-white/40">
          لا مقالات منشورة بعد
        </p>
      )}

      {!loading && posts && posts.length > 0 && (
        <div className="space-y-4">
          {posts.map((p) => {
            return (
              <article
                key={p.id}
                className="overflow-hidden rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 backdrop-blur-xl transition hover:border-sovereign-gold/30"
              >
                <div className="flex flex-col gap-4 p-5 sm:flex-row">
                  {p.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.imageUrl}
                      alt={p.title}
                      className="h-28 w-full shrink-0 rounded-2xl object-cover sm:w-40"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-28 w-full shrink-0 items-center justify-center rounded-2xl bg-sovereign-gold/5 sm:w-40">
                      <BookOpen className="h-8 w-8 text-sovereign-gold/30" />
                    </div>
                  )}

                  <div className="flex flex-1 flex-col gap-2">
                    <div className="flex items-center gap-2 text-[10px] font-bold text-white/40">
                      {p.category && (
                        <span className="rounded-full bg-sovereign-gold/10 px-2.5 py-0.5 text-sovereign-gold">
                          {p.category}
                        </span>
                      )}
                      {p.readTime && (
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {p.readTime} دقائق
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-black leading-snug text-white">{p.title}</h3>
                    {p.excerpt && (
                      <p className="text-xs leading-relaxed text-white/50">{p.excerpt}</p>
                    )}
                    <div className="mt-auto flex items-center justify-between">
                      <p className="flex items-center gap-1 text-[10px] font-bold text-white/35">
                        <PenLine className="h-3 w-3" />
                        {p.authorName ?? "تحرير المجلة"}
                        <span dir="ltr" className="mx-1 font-mono">
                          · {new Date(p.createdAt).toLocaleDateString("ar-DZ")}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
