"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  Crown,
  MapPin,
  Search,
  Star,
  Loader2,
  PackageSearch,
  Heart,
  Ban,
  RefreshCw,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { CatalogData, CatalogProduct } from "./types";
import { formatDZD } from "@/lib/payments/dzd";

interface CatalogViewProps {
  onOpenProduct: (p: CatalogProduct) => void;
  onToggleWishlist: (p: CatalogProduct) => void;
  wishlistBusyId: string | null;
  wishlistPatch?: {
    productId: string;
    inWishlist: boolean;
    v: number;
  } | null;
}

export function CatalogView({
  onOpenProduct,
  onToggleWishlist,
  wishlistBusyId,
  wishlistPatch,
}: CatalogViewProps) {
  const [data, setData] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCat, setActiveCat] = useState(""); // "" = all
  const [typeFilter, setTypeFilter] = useState(""); // "" | rental | sale
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 350);
    return () => clearTimeout(t);
  }, [q]);

  const load = React.useCallback(() => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const params = new URLSearchParams();
    if (activeCat) params.set("category", activeCat);
    if (typeFilter) params.set("type", typeFilter);
    if (debouncedQ) params.set("q", debouncedQ);
    fetch(`/api/catalog?${params.toString()}`, { signal: ac.signal })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "خطأ");
        return json as CatalogData;
      })
      .then((json) => {
        setData(json);
        setError(null);
      })
      .catch((e) => {
        if ((e as Error)?.name === "AbortError") return;
        setError("تعذّر تحميل الكتالوج — تحقّق من الاتصال");
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
  }, [activeCat, typeFilter, debouncedQ]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  // Wishlist patches are DERIVED during render (no effect needed)
  const products = useMemo(() => {
    const list = data?.products ?? [];
    if (!wishlistPatch) return list;
    return list.map((p) =>
      p.id === wishlistPatch.productId
        ? { ...p, inWishlist: wishlistPatch.inWishlist }
        : p
    );
  }, [data, wishlistPatch]);

  return (
    <section aria-label="كتالوج المنتجات" className="w-full max-w-5xl space-y-6">
      {/* Toolbar: search + type filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ابحث في الكتالوج… (قفطان، بدلة، فستان)"
            aria-label="البحث في الكتالوج"
            className="h-12 rounded-2xl border-white/10 bg-white/5 pe-11 text-sm text-white placeholder:text-white/25 focus-visible:ring-sovereign-gold"
          />
        </div>
        <div className="flex gap-2" role="tablist" aria-label="نوع الإدراج">
          {[
            { v: "", label: "الكل" },
            { v: "rental", label: "للإيجار" },
            { v: "sale", label: "للبيع" },
          ].map((opt) => (
            <button
              key={opt.v || "all"}
              role="tab"
              aria-selected={typeFilter === opt.v}
              onClick={() => setTypeFilter(opt.v)}
              className={cn(
                "h-12 min-w-[88px] rounded-2xl border px-4 text-xs font-bold transition",
                typeFilter === opt.v
                  ? "border-sovereign-gold bg-sovereign-gold/15 text-sovereign-gold"
                  : "border-white/10 bg-white/[0.03] text-white/60 hover:border-sovereign-gold/40 hover:text-white"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Category chips */}
      {data && data.categories.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActiveCat("")}
            className={cn(
              "min-h-11 rounded-full border px-5 py-2 text-[11px] font-bold transition",
              activeCat === ""
                ? "border-sovereign-gold bg-sovereign-gold/15 text-sovereign-gold"
                : "border-white/10 bg-white/[0.03] text-white/60 hover:border-sovereign-gold/40 hover:text-white"
            )}
          >
            كل الفئات ({data.products.length})
          </button>
          {data.categories.map((c) => (
            <button
              key={c.id}
              onClick={() => setActiveCat(c.id === activeCat ? "" : c.id)}
              className={cn(
                "min-h-11 rounded-full border px-5 py-2 text-[11px] font-bold transition",
                activeCat === c.id
                  ? "border-sovereign-gold bg-sovereign-gold/15 text-sovereign-gold"
                  : "border-white/10 bg-white/[0.03] text-white/60 hover:border-sovereign-gold/40 hover:text-white"
              )}
            >
              {c.nameAr}
            </button>
          ))}
        </div>
      )}

      {/* States */}
      {error && (
        <div className="flex flex-col items-center gap-4 rounded-[24px] border border-red-500/30 bg-red-500/10 p-10 text-center">
          <p className="text-sm font-bold text-red-300">{error}</p>
          <button
            onClick={load}
            className="flex min-h-11 items-center gap-2 rounded-full border border-red-400/40 px-6 text-xs font-bold text-red-200 transition hover:bg-red-500/20"
          >
            <RefreshCw className="h-4 w-4" /> إعادة المحاولة
          </button>
        </div>
      )}

      {loading && !data && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded-[28px] border border-white/10 bg-white/[0.02] p-4">
              <Skeleton className="h-44 w-full rounded-2xl bg-white/10" />
              <Skeleton className="mt-4 h-4 w-3/4 bg-white/10" />
              <Skeleton className="mt-2 h-4 w-1/2 bg-white/10" />
            </div>
          ))}
        </div>
      )}

      {!loading && !error && products.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-[28px] border border-white/10 bg-white/[0.02] p-12 text-center">
          <PackageSearch className="h-10 w-10 text-sovereign-gold/50" />
          <p className="text-sm font-bold text-white/60">لا توجد منتجات مطابقة لبحثك</p>
          <p className="text-xs text-white/40">جرّب كلمة بحث أخرى أو غيّر الفئة</p>
        </div>
      )}

      {/* Product grid */}
      {products.length > 0 && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              onOpen={() => onOpenProduct(p)}
              onWishlist={() => onToggleWishlist(p)}
              wishlistBusy={wishlistBusyId === p.id}
            />
          ))}
        </div>
      )}

      {/* Subtle pending overlay when refining */}
      {loading && data && (
        <div className="flex items-center justify-center gap-3 py-4 text-white/40">
          <Loader2 className="h-4 w-4 animate-spin text-sovereign-gold" />
          <span className="text-xs font-bold">جارٍ التحديث…</span>
        </div>
      )}
    </section>
  );
}

/* ── Product Card ──────────────────────────────────────────── */

function ProductCard({
  product,
  onOpen,
  onWishlist,
  wishlistBusy,
}: {
  product: CatalogProduct;
  onOpen: () => void;
  onWishlist: () => void;
  wishlistBusy: boolean;
}) {
  return (
    <article
      className="group relative flex flex-col overflow-hidden rounded-[28px] border border-white/10 bg-sovereign-obsidian/60 transition-all duration-500 hover:border-sovereign-gold/40 hover:shadow-[0_0_35px_rgba(197,160,89,0.12)]"
    >
      {/* Image */}
      <button
        onClick={onOpen}
        aria-label={`عرض تفاصيل ${product.nameAr}`}
        className="relative block h-48 w-full overflow-hidden bg-white/5"
      >
        {product.primaryImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.primaryImage}
            alt={product.nameAr}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <PackageSearch className="h-10 w-10 text-white/20" />
          </div>
        )}
        {/* badges */}
        <div className="absolute top-3 right-3 flex flex-col gap-2">
          {product.isPremium && (
            <span className="flex items-center gap-1 rounded-full bg-sovereign-black/70 px-3 py-1 text-[9px] font-black text-sovereign-gold backdrop-blur">
              <Crown className="h-3 w-3" /> مميز
            </span>
          )}
          {!product.isAvailable && (
            <span className="flex items-center gap-1 rounded-full bg-red-950/80 px-3 py-1 text-[9px] font-black text-red-300 backdrop-blur">
              <Ban className="h-3 w-3" /> غير متاح
            </span>
          )}
        </div>
        {product.listingType === "sale" && (
          <span className="absolute top-3 left-3 rounded-full bg-sovereign-gold px-3 py-1 text-[9px] font-black text-sovereign-black">
            للبيع
          </span>
        )}
      </button>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-black leading-snug text-white">{product.nameAr}</h3>
          <button
            onClick={onWishlist}
            disabled={wishlistBusy}
            aria-label={
              product.inWishlist ? "إزالة من المفضلة" : "إضافة إلى المفضلة"
            }
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition",
              product.inWishlist
                ? "border-red-400/50 bg-red-500/15 text-red-300"
                : "border-white/10 text-white/40 hover:border-sovereign-gold/50 hover:text-sovereign-gold",
              wishlistBusy && "opacity-50"
            )}
          >
            {wishlistBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Heart className={cn("h-4 w-4", product.inWishlist && "fill-current")} />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-white/45">
          <span className="flex items-center gap-1">
            <Star className="h-3.5 w-3.5 fill-sovereign-gold text-sovereign-gold" />
            {product.rating.toFixed(1)}
          </span>
          {product.vendor && (
            <span className="flex items-center gap-1">
              {product.vendor.isVerified && (
                <BadgeCheck className="h-3.5 w-3.5 text-sovereign-gold/70" />
              )}
              {product.vendor.nameAr}
            </span>
          )}
          {product.locationName && (
            <span className="flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" />
              {product.locationName}
            </span>
          )}
        </div>

        <div className="mt-auto flex items-end justify-between border-t border-white/5 pt-3">
          <div>
            <span className="block text-[9px] font-black uppercase tracking-[0.15em] text-white/35">
              {product.listingType === "sale" ? "سعر البيع" : "سعر اليوم"}
            </span>
            <span className="text-lg font-black text-sovereign-gold">
              {formatDZD(product.pricePerDay)}
            </span>
          </div>
          <button
            onClick={onOpen}
            className="flex min-h-11 items-center rounded-full border border-sovereign-gold/40 px-6 text-[11px] font-black text-sovereign-gold transition hover:bg-sovereign-gold/10"
          >
            {product.listingType === "sale" ? "عرض وشراء" : "احجز الآن"}
          </button>
        </div>
      </div>
    </article>
  );
}
