'use client';

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  ShoppingCart,
  Trash2,
  Calendar,
  Zap,
  Package,
  ArrowRight,
  MapPin,
  Loader2
} from 'lucide-react';
import { toast } from 'sonner';
import { formatNumber } from '@/lib/utils';
import { useAuthStore } from '@/lib/store';
import { bookingsApi } from '@/lib/api';

interface CartItem {
  id: string;
  product_id: string;
  start_date: string;
  end_date: string;
  quantity?: number;
  product: {
    id: string;
    name_ar: string;
    name_en?: string;
    price_per_day: number;
    primary_image?: string;
    images?: Array<{ image: string }>;
    category?: { name_ar: string; name_en?: string };
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

import { ParticleField } from '@/components/ui/particle-field';
import { motion, AnimatePresence } from 'framer-motion';
import { MagneticButton } from '@/components/ui/magnetic-button';
import { BranchSelector } from '@/components/branch-selector';
import { BundleSelector } from '@/components/bundle-selector';

class SafeWrapper extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

export default function CartPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuthStore();
  const [sameDayDelivery, setSameDayDelivery] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState('');

  // Redirect if not authenticated
  useEffect(() => {
    if (!isAuthenticated) {
      router.push('/login?redirect=/cart');
    }
  }, [isAuthenticated, router]);

  const { data: cart, isLoading } = useQuery({
    queryKey: ['cart'],
    queryFn: () => fetch('/api/bookings/cart', { credentials: 'include' }).then(r => r.json()).then(d => d.data || d),
    enabled: isAuthenticated,
  });

  const removeFromCartMutation = useMutation({
    mutationFn: (itemId: string) => fetch('/api/bookings/cart/items/' + itemId, { method: 'DELETE', credentials: 'include' }).then(r => r.json()),
    onMutate: async (itemId) => {
      // Cancel any outgoing refetchs (so they don't overwrite our optimistic update)
      await queryClient.cancelQueries({ queryKey: ['cart'] });

      // Snapshot the previous value
      const previousCart = queryClient.getQueryData(['cart']);

      // Optimistically update to the new value
      if (previousCart) {
        if (Array.isArray(previousCart)) {
          queryClient.setQueryData(['cart'], (previousCart as CartItem[]).filter((item: CartItem) => item.id !== itemId));
        } else {
          queryClient.setQueryData(['cart'], (old: { items?: CartItem[] }) => ({
            ...old,
            items: (old.items as CartItem[] || []).filter((item: CartItem) => item.id !== itemId),
          }));
        }
      }

      // Return a context object with the snapshotted value
      return { previousCart };
    },
    onError: (err, itemId, context) => {
      // Rollback to the previous value if mutation fails
      if (context?.previousCart) {
        queryClient.setQueryData(['cart'], context.previousCart);
      }
      toast.error('حدث خطأ أثناء حذف المنتج');
    },
    onSettled: () => {
      // Final sync with server
      queryClient.invalidateQueries({ queryKey: ['cart'] });
    },
    onSuccess: () => {
      toast.success('تم حذف المنتج من السلة');
    },
  });

  const createBookingMutation = useMutation({
    mutationFn: async () => {
      if (!items || items.length === 0) throw new Error('السلة فارغة');

      const bookings: { id: string }[] = [];

      // Create a booking for each cart item
      for (const item of items) {
        const res = await bookingsApi.create({
          product_id: item.product_id,
          start_date: item.start_date,
          end_date: item.end_date,
          quantity: item.quantity || 1,
          has_insurance: false,
          extra_services: [],
        });
        if (res.data && 'id' in (res.data as Record<string, unknown>)) {
          bookings.push(res.data as { id: string });
        } else {
          // Surface the REAL API rejection reason (e.g. SUBSCRIPTION_LIMIT)
          const apiMsg = (res as { message_ar?: string; message_en?: string }).message_ar
            || (res as { message_en?: string }).message_en
            || 'فشل إنشاء الحجز';
          throw new Error(apiMsg);
        }
      }

      // Clear the cart by deleting each item
      for (const item of items) {
        await fetch('/api/bookings/cart/items/' + item.id, {
          method: 'DELETE',
          credentials: 'include',
        });
      }

      return bookings;
    },
    onSuccess: (bookings) => {
      queryClient.invalidateQueries({ queryKey: ['cart'] });

      const firstBookingId = bookings.length > 0 ? bookings[0].id : null;
      router.push(
        firstBookingId
          ? `/checkout?booking_id=${firstBookingId}`
          : '/checkout'
      );
    },
    onError: (error: unknown) => {
      toast.error(
        (error instanceof Error ? error.message : String(error)) ||
          'حدث خطأ أثناء إنشاء الحجز'
      );
    },
  });

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="h-16 w-16 rounded-full border-t-4 border-sovereign-gold animate-spin"></div>
          <p className="text-sovereign-gold animate-pulse font-bold">جاري استرجاع سلتكم الأنيقة...</p>
        </div>
      </div>
    );
  }

  const items: CartItem[] = Array.isArray(cart) ? (cart as CartItem[]) : (cart?.items as CartItem[] || []);
  const totalPrice = items.reduce((sum: number, item: CartItem) => {
    const days = Math.ceil(
      (new Date(item.end_date).getTime() - new Date(item.start_date).getTime()) /
      (1000 * 60 * 60 * 24)
    );
    return sum + (item.product.price_per_day * days);
  }, 0);

  // Get first item for packaging display
  const firstItem = items[0];

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('ar-DZ', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  if (items.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center relative">
        <ParticleField />
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center z-10 card-glass p-12 rounded-[2.5rem] max-w-lg mx-4"
        >
          <div className="w-24 h-24 bg-gradient-to-br from-sovereign-gold to-sovereign-gold rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-xl">
            <ShoppingCart className="h-12 w-12 text-white" />
          </div>
          <h2 className="text-4xl font-bold mb-4 bg-gradient-to-r from-sovereign-gold to-sovereign-gold bg-clip-text text-transparent">سلتكم اللطيفة فارغة</h2>
          <p className="text-muted-foreground mb-8 text-lg">
            يبدو أنكم لم تختاروا بعد ما يناسب تألقكم في مناسبتكم القادمة.
          </p>
          <MagneticButton asChild size="lg" className="px-8">
            <Link href="/products">اكتشفوا المجموعة الكاملة</Link>
          </MagneticButton>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen pb-20">
      <ParticleField />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="container mx-auto px-4 py-12 relative z-10"
      >
        <div className="mb-12 text-center">
          <h1 className="text-5xl md:text-7xl font-bold mb-4 bg-gradient-to-r from-sovereign-gold via-sovereign-gold to-sovereign-gold bg-clip-text text-transparent">
            حقيبة أناقتكم
          </h1>
          <p className="text-xl text-muted-foreground font-medium">
            أنتم على بعد خطوة واحدة من التألق المطلق
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
          {/* Cart Items */}
          <div className="lg:col-span-2 space-y-6">
            {/* Bundle upgrade at top of cart */}
            <SafeWrapper><BundleSelector startDate={null} endDate={null} /></SafeWrapper>

            <AnimatePresence mode="popLayout">
              {items.map((item: CartItem, index: number) => {
                const days = Math.ceil(
                  (new Date(item.end_date).getTime() - new Date(item.start_date).getTime()) /
                  (1000 * 60 * 60 * 24)
                );
                const itemTotal = item.product.price_per_day * days;
                const primaryImage = item.product.primary_image ||
                  item.product.images?.[0]?.image ||
                  '/placeholder-product.jpg';

                return (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.9, x: -50 }}
                    transition={{ delay: index * 0.1 }}
                  >
                    <Card className="card-glass border-0 overflow-hidden group">
                      <CardContent className="p-0">
                        <div className="flex flex-col sm:flex-row gap-6">
                          <div className="relative w-full sm:w-48 h-64 sm:h-48 flex-shrink-0 group-hover:scale-105 transition-transform duration-500">
                            <Image
                              src={primaryImage}
                              alt={item.product.name_ar}
                              fill
                              className="object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
                          </div>

                          <div className="flex-1 p-6 space-y-4">
                            <div className="flex items-start justify-between">
                              <div>
                                {item.product.category && (
                                  <Badge className="mb-2 bg-sovereign-gold/10 text-sovereign-gold border-sovereign-gold/20">
                                    {item.product.category.name_ar}
                                  </Badge>
                                )}
                                <h3 className="font-bold text-2xl group-hover:text-sovereign-gold transition-colors">{item.product.name_ar}</h3>
                              </div>
                              <MagneticButton
                                variant="ghost"
                                size="icon"
                                className="text-muted-foreground hover:text-red-500 hover:bg-red-500/10"
                                onClick={() => removeFromCartMutation.mutate(item.id)}
                              >
                                <Trash2 className="h-5 w-5" />
                              </MagneticButton>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="flex items-center gap-3 text-muted-foreground bg-white/5 p-3 rounded-2xl border border-white/10">
                                <Calendar className="h-5 w-5 text-sovereign-gold" />
                                <span className="text-sm font-medium">
                                  {formatDate(item.start_date)} - {formatDate(item.end_date)}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 text-muted-foreground bg-white/5 p-3 rounded-2xl border border-white/10">
                                <div className="w-5 h-5 rounded-full bg-sovereign-gold/20 flex items-center justify-center text-sovereign-gold">
                                  <Zap className="h-3 w-3" />
                                </div>
                                <span className="text-sm font-medium">
                                  {days} {days === 1 ? 'يوم' : 'أيام'} كراء
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-end pt-2">
                              <div className="text-2xl font-black bg-gradient-to-r from-sovereign-gold to-sovereign-gold bg-clip-text text-transparent">
                                {formatNumber(itemTotal)} دج
                              </div>
                            </div>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>

          {/* Order Summary */}
          <div className="lg:col-span-1">
            <Card className="card-glass border-0 rounded-[2.5rem] overflow-hidden sticky top-24">
              <div className="p-8 space-y-8">
                <h2 className="text-3xl font-bold bg-gradient-to-r from-sovereign-gold to-sovereign-gold bg-clip-text text-transparent">ملخص الجمال</h2>

                <div className="space-y-4">
                  {items.map((item: CartItem) => {
                    const days = Math.ceil(
                      (new Date(item.end_date).getTime() - new Date(item.start_date).getTime()) /
                      (1000 * 60 * 60 * 24)
                    );
                    const itemTotal = item.product.price_per_day * days;
                    return (
                      <div key={item.id} className="flex justify-between items-center text-sm font-medium">
                        <span className="text-muted-foreground">{item.product.name_ar}</span>
                        <span className="text-foreground">{formatNumber(itemTotal)} دج</span>
                      </div>
                    );
                  })}
                </div>

                {firstItem && (
                  <div className="p-4 bg-sovereign-gold/5 border border-sovereign-gold/20 rounded-2xl flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-sovereign-gold/20 flex items-center justify-center text-sovereign-gold">
                      <Package className="h-6 w-6" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-bold text-sovereign-gold">تغليف Gala الفاخر</p>
                      <p className="text-xs text-sovereign-gold/80 font-medium">
                        تغليف أنيق يليق بمناسبتكم
                      </p>
                    </div>
                  </div>
                )}

                {/* Delivery Address */}
                <div className="p-4 bg-white/5 border border-white/10 rounded-2xl space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <MapPin className="h-4 w-4 text-sovereign-gold" />
                    <span>عنوان التوصيل</span>
                  </div>
                  <input
                    type="text"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="أدخل عنوان التوصيل الكامل..."
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-sovereign-gold/30 focus:border-sovereign-gold/30 transition-all"
                    dir="rtl"
                  />
                </div>

                {/* Same-day Delivery Option */}
                <div className="p-4 bg-sovereign-gold/5 border border-sovereign-gold/20 rounded-2xl">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Switch
                        id="same-day-delivery"
                        checked={sameDayDelivery}
                        onCheckedChange={setSameDayDelivery}
                        className="data-[state=checked]:bg-sovereign-gold"
                      />
                      <Label htmlFor="same-day-delivery" className="cursor-pointer font-bold text-sovereign-gold flex items-center gap-2">
                        <Zap className="h-4 w-4" />
                        تسليم سريع اليوم
                      </Label>
                    </div>
                    <span className="text-sm font-black text-sovereign-gold">
                      +500 دج
                    </span>
                  </div>
                </div>

                <div className="pt-8 border-t border-white/10 space-y-4">
                  {sameDayDelivery && (
                    <div className="flex justify-between text-sm font-medium">
                      <span className="text-muted-foreground font-bold">رسوم السرعة القصوى</span>
                      <span className="text-sovereign-gold">500 دج</span>
                    </div>
                  )}
                  <div className="flex justify-between items-end">
                    <span className="text-xl font-bold opacity-60">المبلغ الإجمالي</span>
                    <span className="text-4xl font-black bg-gradient-to-r from-sovereign-gold to-sovereign-gold/60 bg-clip-text text-transparent">
                      {formatNumber(totalPrice + (sameDayDelivery ? 500 : 0))} دج
                    </span>
                  </div>
                </div>

                <div className="space-y-4 pt-4">
                  {/* Branch selector near checkout */}
                  <SafeWrapper><BranchSelector /></SafeWrapper>
                  <MagneticButton
                    className="w-full h-16 text-xl font-bold shadow-2xl shadow-sovereign-gold/20 bg-gradient-to-r from-sovereign-gold to-yellow-500 text-black border-0"
                    size="lg"
                    onClick={() => createBookingMutation.mutate()}
                    disabled={createBookingMutation.isPending}
                    withConfetti
                  >
                    {createBookingMutation.isPending ? (
                      <><Loader2 className="h-5 w-5 animate-spin mr-3" />جاري التألق...</>
                    ) : (
                      <>
                        تأكيد الحجز الملكي
                        <ArrowRight className="h-6 w-6 mr-3" />
                      </>
                    )}
                  </MagneticButton>

                  <MagneticButton variant="ghost" className="w-full h-12 font-bold text-muted-foreground hover:text-white" asChild>
                    <Link href="/products">متابعة تصفح الجمال</Link>
                  </MagneticButton>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
