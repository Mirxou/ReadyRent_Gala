"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { motion } from 'framer-motion';
import { Star, Heart, MapPin, Shield } from 'lucide-react';
import { cn, formatNumber } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { SovereignButton } from '@/shared/components/sovereign/sovereign-button';
import { SovereignGlow, SovereignSparkle } from '@/shared/components/sovereign/sovereign-sparkle';
import { IdentityShield } from '@/shared/components/sovereign/identity-shield';
import { productsApi } from '@/lib/api';

interface Product {
  id: string;
  slug?: string;
  is_premium?: boolean;
  vendor_trust_score?: number;
  vendor_verified?: boolean;
  is_verified?: boolean;
  images?: string | Array<{ image?: string; url?: string }>;
  primary_image?: string;
  image?: string;
  category_name?: string;
  category?: { name_ar?: string };
  location_name?: string;
  location?: string;
  name_ar?: string;
  rating?: number;
  supported_units?: string;
  price_per_hour?: number;
  price_per_month?: number;
  price_per_day?: number;
  required_kyc_tier?: string;
  deposit_mode?: string;
  is_wishlisted?: boolean;
}

interface ProductCardProps {
  product: Product;
  priority?: boolean;
}

export function ProductCard({ product, priority = false }: ProductCardProps) {
  const PLACEHOLDER = '/placeholder-product.jpg';
  const isElite = Boolean(product.is_premium) || (product.vendor_trust_score ?? 0) > 90;
  const vendorVerified = product.vendor_verified || product.is_verified;
  const vendorTrustScore = Number(product.vendor_trust_score || 0);
  const images = product.images as Array<{ image?: string; url?: string }> | undefined;
  const primaryImage = product.primary_image || images?.[0]?.image || images?.[0]?.url || product.image || PLACEHOLDER;
  const [isWishlisted, setIsWishlisted] = useState(Boolean(product.is_wishlisted));
  const [wishlistLoading, setWishlistLoading] = useState(false);

  const handleToggleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (wishlistLoading) return;
    setWishlistLoading(true);
    const prev = isWishlisted;
    setIsWishlisted(!prev);
    try {
      if (prev) {
        await productsApi.removeFromWishlist(String(product.id));
      } else {
        await productsApi.addToWishlist(String(product.id));
      }
    } catch {
      setIsWishlisted(prev);
    } finally {
      setWishlistLoading(false);
    }
  };

  const categoryDisplay = product.category_name || product.category?.name_ar || 'التصنيف';
  const locationDisplay = product.location_name || product.location || 'الجزائر العاصمة';

  return (
    <SovereignGlow color={'gold'}>
        <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            whileHover={{ y: -10 }}
            transition={{ duration: 0.6, ease: [0.23, 1, 0.32, 1] }}
            className="group relative flex flex-col bg-card rounded-[2.5rem] border border-border overflow-hidden shadow-2xl transition-all duration-500 hover:border-sovereign-gold/20"
        >
            {/* Image AUTHORITY */}
            <Link href={`/products/${product.id || product.slug}`} className="block relative aspect-[3/4] overflow-hidden">
                <Image
                    src={primaryImage}
                    alt={product.name_ar || 'صورة المنتج'}
                    fill
                    className="object-cover transition-transform duration-1000 group-hover:scale-110"
                    priority={priority}
                />
                
                {/* Elite Overlay Gradient */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-700" />

                {/* Sovereign Badges */}
                <div className="absolute top-6 right-6 flex flex-col gap-3">
                    <SovereignSparkle active={isElite}>
                        <Badge className={cn(
                            "px-4 py-1.5 text-[9px] font-black uppercase tracking-widest border-none shadow-2xl italic",
                            isElite ? "bg-sovereign-gold text-black" : "bg-black/60 text-white backdrop-blur-md"
                        )}>
                            {isElite ? 'متميز' : 'معتمد'}
                        </Badge>
                    </SovereignSparkle>
                </div>

                <div className="absolute top-6 left-6 opacity-0 group-hover:opacity-100 transition-opacity">
                    <IdentityShield status={vendorVerified ? 'verified' : 'unverified'} showLabel={false} trustScore={vendorTrustScore} className="w-12 h-12" />
                </div>

                <div className="absolute bottom-6 inset-x-6">
                    <SovereignButton variant="primary" className="w-full h-12 text-xs font-black uppercase tracking-widest opacity-0 translate-y-4 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-500 rounded-xl" withShimmer>
                        عرض التفاصيل
                    </SovereignButton>
                </div>
            </Link>

            {/* Narrative Section */}
            <div className="p-8 space-y-6 flex-1 flex flex-col">
                <div className="flex justify-between items-start">
                    <div className="space-y-1">
                        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-sovereign-gold/60">{categoryDisplay}</p>
                        <h3 className="text-xl font-black italic tracking-tighter group-hover:text-sovereign-gold transition-colors line-clamp-1">
                            {product.name_ar}
                        </h3>
                    </div>
                    <div className="flex items-center gap-2 px-3 py-1 bg-muted rounded-full border border-border">
                        <Star className="w-3 h-3 fill-sovereign-gold text-sovereign-gold" />
                        <span className="text-xs font-bold font-mono tracking-tighter">{Number(product.rating || 0).toFixed(1)}</span>
                    </div>
                </div>

                <div className="flex items-center gap-2 text-muted-foreground opacity-60">
                    <MapPin className="w-3 h-3" />
                    <span className="text-[10px] font-black uppercase tracking-widest">{locationDisplay}</span>
                </div>

                <div className="pt-6 border-t border-border flex items-end justify-between mt-auto">
                    <div className="space-y-0.5">
                        {/* P1: dynamic price label based on supported_units */}
                        <p className="text-[9px] font-black text-muted-foreground uppercase opacity-40">
                            {(() => {{
                              const u = String(product.supported_units || 'DAY');
                              if (u.includes('HOUR')) return 'السعر للساعة';
                              if (u.includes('MONTH')) return 'السعر للشهر';
                              return 'السعر لليوم';
                            }})()}
                        </p>
                        <p className="text-2xl font-black tracking-tighter">
                            {formatNumber(
                              ((product.price_per_hour || 0) && String(product.supported_units || 'DAY').includes('HOUR'))
                                ? product.price_per_hour || 0
                                : ((product.price_per_month || 0) && String(product.supported_units || 'DAY').includes('MONTH'))
                                  ? product.price_per_month || 0
                                  : product.price_per_day || 0
                            )} <span className="text-xs font-normal opacity-40">دج</span>
                        </p>
                        {/* P1: KYC badge if product requires verification */}
                        {product.required_kyc_tier && product.required_kyc_tier !== 'NONE' && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[9px] font-bold text-amber-600 bg-amber-500/10 px-2 py-0.5 rounded-full">
                            <Shield className="w-2.5 h-2.5" /> يتطلب توثيق
                          </span>
                        )}
                        {/* P1: deposit mode badge */}
                        {product.deposit_mode === 'NONE' && (
                          <span className="inline-flex items-center gap-1 ml-1 text-[9px] font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                            بدون ضمان
                          </span>
                        )}
                    </div>
                    <button
                      onClick={handleToggleWishlist}
                      disabled={wishlistLoading}
                      className={cn(
                        "w-10 h-10 rounded-full flex items-center justify-center transition-all",
                        isWishlisted
                          ? "bg-red-500/10 text-red-500"
                          : "bg-muted text-muted-foreground hover:text-red-500 hover:bg-red-500/10"
                      )}
                    >
                        <Heart className={cn("w-5 h-5", isWishlisted && "fill-current")} />
                    </button>
                </div>
            </div>
        </motion.div>
    </SovereignGlow>
  );
}
