import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  BadgeCheck,
  CalendarDays,
  MapPin,
  ShieldCheck,
  Star,
} from "lucide-react";
import { db } from "@/lib/db";
import { formatDZD } from "@/lib/dzd";
import { siteUrl } from "@/lib/site-url";
import { toCatalogProduct } from "@/lib/products/catalog-shape";

// ═══════════════════════════════════════════════════════════════
// G3 — صفحة المنتج العامة الخادمية /products/[id]
// وجهة الوسوم الحقيقية: <title> وdescription وog:title/og:description/
// og:image وcanonical تُبنى من Prisma على الخادم عند كل طلب — نفس
// بيانات الكتالوج الحية لا قوالب ثابتة. الجسم: بطاقة عربية RTL
// سريعة (بلا JavaScript تفاعلي) بسعر اليوم/الضمان وشارة البائع
// ووصف حقيقي + CTA يقود إلى التطبيق التفاعلي الكامل عبر الرابط
// العميق /?product=<id> (يفتح حوار الحجز مباشرة).
// غير موجود/غير متاح → notFound() بلا وسم robots خادع.
// ═══════════════════════════════════════════════════════════════

interface PageProps {
  params: Promise<{ id: string }>;
}

async function loadProduct(id: string) {
  if (!id || id.length > 64) return null;
  const product = await db.product.findUnique({
    where: { id },
    include: { category: true, vendor: true },
  });
  // غير المتاح (is_available=false) ليس صفحة عامة — notFound صادق
  return product && product.isAvailable ? product : null;
}

/** وصف تعريفي قصير من حقول المنتج الحقيقية (بلا اختلاق). */
function buildDescription(p: {
  nameAr: string;
  description: string | null;
  listingType: string;
  pricePerDay: number | bigint; // درع Phase L — bigint على مخطط PG
}): string {
  const kind = p.listingType === "sale" ? "للبيع" : "للكراء";
  const base = p.description?.trim() || "أصل موثق بضمان رقمي على منصة STANDARD";
  const brief = base.length > 160 ? `${base.slice(0, 157)}…` : base;
  return `${p.nameAr} ${kind} على STANDARD — ${formatDZD(Number(p.pricePerDay))}${
    p.listingType === "sale" ? "" : " في اليوم"
  }. ${brief}`;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const p = await loadProduct(id);
  if (!p) {
    return {
      title: "المنتج غير موجود | STANDARD",
      robots: { index: false, follow: false },
    };
  }

  const base = await siteUrl();
  const description = buildDescription(p);
  const image = p.primaryImage || null;
  const title = `${p.nameAr} | STANDARD`;

  return {
    metadataBase: base,
    title,
    description,
    alternates: { canonical: `/products/${p.id}` },
    openGraph: {
      type: "website",
      siteName: "STANDARD",
      locale: "ar_DZ",
      title,
      description,
      ...(image ? { images: [{ url: image, alt: p.nameAr }] } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

export default async function ProductPage({ params }: PageProps) {
  const { id } = await params;
  const row = await loadProduct(id);
  if (!row) notFound();

  // الشكل الموحد نفسه (toCatalogProduct) — لكن بلا حاجة لـ wishlist هنا
  const product = toCatalogProduct(row);
  const isRental = product.listingType !== "sale";
  const image = product.primaryImage;

  return (
    <main className="flex min-h-screen flex-col bg-sovereign-black text-white">
      {/* ── رأس مصغر ─────────────────────────────────────────── */}
      <header className="border-b border-white/5">
        <div className="mx-auto flex h-16 max-w-3xl items-center px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-3" aria-label="الصفحة الرئيسية STANDARD">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-sovereign-gold/30 bg-sovereign-gold/10">
              <ShieldCheck className="h-4 w-4 text-sovereign-gold" />
            </div>
            <div className="text-right leading-tight">
              <div className="text-sm font-black tracking-tight text-sovereign-gold">
                STANDARD
              </div>
              <div className="text-[9px] font-bold uppercase tracking-[0.25em] text-white/35">
                هنا الأصول بضمان رقمي
              </div>
            </div>
          </Link>
        </div>
      </header>

      {/* ── بطاقة المنتج ─────────────────────────────────────── */}
      <section className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <div className="overflow-hidden rounded-[32px] border border-white/10 bg-sovereign-obsidian/70 backdrop-blur-xl">
          {image && (
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-white/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image}
                alt={product.nameAr}
                className="h-full w-full object-cover"
              />
              {product.isPremium && (
                <span className="absolute top-4 right-4 rounded-full border border-sovereign-gold/40 bg-sovereign-black/70 px-3 py-1 text-[10px] font-black text-sovereign-gold backdrop-blur">
                  مميّز
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col gap-5 p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              {product.category && (
                <span className="rounded-full bg-sovereign-gold/10 px-3 py-1 text-[11px] font-bold text-sovereign-gold">
                  {product.category.nameAr}
                </span>
              )}
              {product.isVerified && (
                <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300">
                  <BadgeCheck className="h-3.5 w-3.5" />
                  موثّق
                </span>
              )}
              <span className="rounded-full bg-white/5 px-3 py-1 text-[11px] font-bold text-white/50">
                {isRental ? "للكراء" : "للبيع"}
              </span>
            </div>

            <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
              {product.nameAr}
            </h1>

            <p className="text-sm leading-relaxed text-white/60">
              {product.description?.trim() ||
                "أصل موثّق على منصة STANDARD بدرجة ثقة وضمان رقمي."}
            </p>

            <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-white/5 pt-5">
              <div className="flex flex-col">
                <span className="text-[11px] font-bold text-white/40">
                  {isRental ? "السعر في اليوم" : "سعر البيع"}
                </span>
                <span className="text-xl font-black text-sovereign-gold">
                  {formatDZD(product.pricePerDay)}
                </span>
              </div>
              {isRental && (
                <div className="flex flex-col">
                  <span className="text-[11px] font-bold text-white/40">
                    الضمان المسترد
                  </span>
                  <span className="text-lg font-black text-white/85">
                    {formatDZD(product.depositAmount)}
                  </span>
                </div>
              )}
              <div className="flex flex-col">
                <span className="text-[11px] font-bold text-white/40">التقييم</span>
                <span className="flex items-center gap-1 text-lg font-black text-white/85">
                  <Star className="h-4 w-4 fill-sovereign-gold text-sovereign-gold" />
                  {product.rating.toFixed(1)}
                </span>
              </div>
              {product.locationName && (
                <div className="flex flex-col">
                  <span className="text-[11px] font-bold text-white/40">الموقع</span>
                  <span className="flex items-center gap-1 text-sm font-bold text-white/70">
                    <MapPin className="h-3.5 w-3.5 text-white/40" />
                    {product.locationName}
                  </span>
                </div>
              )}
            </div>

            {product.vendor && (
              <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-sovereign-black/60">
                  <ShieldCheck className="h-5 w-5 text-sovereign-gold/70" />
                </div>
                <div>
                  <p className="text-sm font-black text-white/90">
                    {product.vendor.nameAr}
                  </p>
                  <p className="flex items-center gap-2 text-[11px] font-bold text-white/40">
                    {product.vendor.isVerified && (
                      <span className="flex items-center gap-1 text-emerald-300">
                        <BadgeCheck className="h-3 w-3" />
                        بائع موثّق
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Star className="h-3 w-3 fill-sovereign-gold/70 text-sovereign-gold/70" />
                      {product.vendor.rating.toFixed(1)}
                    </span>
                  </p>
                </div>
              </div>
            )}

            {/* CTA — الرابط العميق يفتح حوار الحجز التفاعلي مباشرة */}
            <Link
              href={`/?product=${product.id}`}
              className="mt-2 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-sovereign-gold px-6 text-sm font-black text-sovereign-black transition hover:brightness-110"
            >
              <CalendarDays className="h-4 w-4" />
              {isRental ? "احجز هذا الأصل الآن" : "اشترِ هذا الأصل الآن"}
            </Link>
            <p className="text-center text-[11px] font-bold leading-relaxed text-white/35">
              الحجز والسداد والضمان الرقمي والعقد الموقّع — كله داخل تطبيق
              STANDARD الآمن.{" "}
              <Link href="/" className="text-white/55 underline-offset-4 hover:text-sovereign-gold hover:underline">
                تصفّح الكتالوج كاملاً
              </Link>
            </p>
          </div>
        </div>
      </section>

      {/* ── تذييل ─────────────────────────────────────────────── */}
      <footer className="mt-auto border-t border-white/5 py-6">
        <p className="px-4 text-center text-[11px] font-bold tracking-wider text-white/35">
          STANDARD — هنا الأصول بضمان رقمي · كراء + بيع © 2025
        </p>
      </footer>
    </main>
  );
}
