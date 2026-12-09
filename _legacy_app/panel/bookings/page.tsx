'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { bookingsApi } from '@/lib/api';
import { AlertTriangle, Calendar, Clock, Package, Shield, Sparkles } from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { motion } from 'framer-motion';
import { ParticleField } from '@/components/ui/particle-field';

interface Booking {
  id: string;
  status: string;
  start_date: string;
  end_date: string;
  total_days: number;
  total_price: number;
  rental_unit: string;
  duration?: number;
  deposit_amount?: number;
  late_fee_charged?: number;
  is_custom_offer?: boolean;
  custom_offer_note?: string;
  product_id: string;
  product?: {
    id: string;
    slug?: string;
    name_ar?: string;
    primary_image?: string;
    product_image?: string;
    images?: Array<{ image?: string; url?: string }>;
    category?: { name_ar?: string };
  };
  product_image?: string;
  product_name?: string;
  escrow_status?: string;
  [key: string]: unknown;
}

export default function BookingsPage() {
  const { isAuthenticated } = useAuthStore();

  const { data: bookings, isLoading } = useQuery({
    queryKey: ['bookings'],
    queryFn: async () => {
      const res = await bookingsApi.getAll();
      if (res.status === 0 || res.meta?.failed) {
        const message = String((res.data as any)?.message_en || 'Connection error');
        throw new Error(message);
      }
      if ((res.data as any)?.success === false) {
        const message = String((res.data as any)?.message_en || 'Error');
        throw new Error(message);
      }
      return res.data;
    },
    enabled: isAuthenticated,
  });

  if (isLoading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="text-center py-12">
          <p className="text-muted-foreground">جاري تحميل الحجوزات...</p>
        </div>
      </div>
    );
  }

  const getStatusBadge = (status: string) => {
    const statusConfig: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
      pending: { label: 'قيد الانتظار', variant: 'outline' },
      confirmed: { label: 'مؤكد', variant: 'default' },
      active: { label: 'قيد الاستخدام', variant: 'default' },
      completed: { label: 'مكتمل', variant: 'secondary' },
      cancelled: { label: 'ملغي', variant: 'destructive' },
    };
    
    const config = statusConfig[status] || { label: status, variant: 'outline' };
    return <Badge variant={config.variant}>{config.label}</Badge>;
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  if (!bookings || bookings.length === 0) {
    return (
      <div className="relative min-h-screen">
        <ParticleField />
        <div className="container mx-auto px-4 py-12 relative z-10">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-12 text-center px-6 py-8 md:px-12 md:py-16"
          >
            <div className="mb-6">
              <h1 
                className="text-5xl md:text-7xl font-bold mb-6 inline-block leading-[1.1] p-2 px-4 bg-gradient-to-r from-purple-500 via-pink-500 to-amber-500 bg-clip-text text-transparent"
              >
                حجوزاتي
              </h1>
            </div>
            <div className="text-center py-12">
              <Package className="h-16 w-16 mx-auto mb-4 text-muted-foreground" />
              <h2 className="text-2xl font-bold mb-2">لا توجد حجوزات</h2>
              <p className="text-muted-foreground mb-6">
                لم تقم بحجز أي منتجات بعد
              </p>
              <Button asChild>
                <Link href="/products">تصفح المنتجات</Link>
              </Button>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  const bookingsTyped = bookings as Booking[] | undefined;

  return (
    <div className="relative min-h-screen">
      <ParticleField />
      <div className="container mx-auto px-4 py-12 relative z-10" style={{ overflow: 'visible' }}>
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-12 text-center"
          style={{ 
            overflow: 'visible', 
            minWidth: '100%',
            padding: '4rem 6rem',
          }}
        >
          <div className="mb-6" style={{ overflow: 'visible', width: '100%' }}>
            <h1 
              className="text-5xl md:text-7xl font-bold mb-6 inline-block leading-[1.5] py-8 pr-24 pl-4 mx-auto w-auto max-w-full overflow-visible whitespace-nowrap bg-gradient-to-r from-purple-500 via-pink-500 to-amber-500 bg-clip-text text-transparent"
            >
              حجوزاتي
            </h1>
          </div>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto mb-6">
            {bookings.length} {bookings.length === 1 ? 'حجز' : 'حجوزات'}
          </p>
        </motion.div>

        <div className="grid grid-cols-1 gap-6">
        {bookingsTyped?.map((booking: Booking) => {
          const primaryImage = booking.product?.primary_image || 
                               booking.product_image || 
                               booking.product?.images?.[0]?.image || 
                               '/placeholder.svg';

          return (
            <Card key={booking.id}>
              <CardContent className="p-6">
                <div className="flex flex-col md:flex-row gap-6">
                  <div className="relative w-full md:w-32 h-40 flex-shrink-0 rounded-lg overflow-hidden">
                    <Image
                      src={primaryImage}
                      alt={booking.product?.name_ar || booking.product_name || 'منتج'}
                      fill
                      sizes="(max-width: 768px) 92vw, 128px"
                      className="object-cover"
                    />
                  </div>

                  <div className="flex-1 space-y-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-xl font-bold mb-1">{booking.product?.name_ar || booking.product_name || 'منتج'}</h3>
                        {booking.product?.category && (
                          <p className="text-sm text-muted-foreground">
                            {booking.product.category.name_ar || 'عام'}
                          </p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        {getStatusBadge(booking.status)}
                        {booking.escrow_status && booking.escrow_status !== 'none' && (
                          <Badge variant="outline" className={
                            booking.escrow_status === 'held'
                              ? 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800'
                              : booking.escrow_status === 'released'
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800'
                                : booking.escrow_status === 'refunded'
                                  ? 'bg-emerald-500/10 text-emerald-800 border-emerald-500/20 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800'
                                  : ''
                          }>
                            {booking.escrow_status === 'held' ? 'محتجز'
                              : booking.escrow_status === 'released' ? 'محرر'
                              : booking.escrow_status === 'refunded' ? 'مسترد'
                              : booking.escrow_status}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="text-sm text-muted-foreground">من</p>
                          <p className="font-semibold">{formatDate(booking.start_date)}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="text-sm text-muted-foreground">إلى</p>
                          <p className="font-semibold">{formatDate(booking.end_date)}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="text-sm text-muted-foreground">المدة</p>
                          <p className="font-semibold">{booking.total_days} {booking.total_days === 1 ? 'يوم' : 'أيام'}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Package className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="text-sm text-muted-foreground">المجموع</p>
                          <p className="font-semibold text-lg text-primary">
                            {Number(booking.total_price).toFixed(0)} دج
                          </p>
                        </div>
                      </div>
                      {/* P1: rental unit + duration display */}
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <p className="text-sm text-muted-foreground">الوحدة</p>
                          <p className="font-semibold text-sm">
                            {booking.rental_unit === 'HOUR' ? 'بالساعة' : booking.rental_unit === 'MONTH' ? 'بالشهر' : 'باليوم'}
                            {booking.duration ? ` (${booking.duration})` : ''}
                          </p>
                        </div>
                      </div>
                      {/* P1: deposit amount display */}
                      {booking.deposit_amount != null && booking.deposit_amount > 0 && (
                        <div className="flex items-center gap-2">
                          <Shield className="h-4 w-4 text-amber-500" />
                          <div>
                            <p className="text-sm text-muted-foreground">الضمان</p>
                            <p className="font-semibold text-sm text-amber-600">{Number(booking.deposit_amount).toFixed(0)} دج</p>
                          </div>
                        </div>
                      )}
                      {/* P1: late fee display */}
                      {booking.late_fee_charged != null && booking.late_fee_charged > 0 && (
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-red-500" />
                          <div>
                            <p className="text-sm text-muted-foreground">رسوم تأخير</p>
                            <p className="font-semibold text-sm text-red-600">{Number(booking.late_fee_charged).toFixed(0)} دج</p>
                          </div>
                        </div>
                      )}
                      {/* P1: custom offer badge */}
                      {booking.is_custom_offer && (
                        <div className="flex items-center gap-2">
                          <Sparkles className="h-4 w-4 text-purple-500" />
                          <div>
                            <p className="text-sm text-muted-foreground">عرض خاص</p>
                            <p className="font-semibold text-sm text-purple-600">{booking.custom_offer_note || 'اتفاق مباشر'}</p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex gap-2 pt-2">
                      <Button variant="outline" asChild>
                        <Link href={`/products/${booking.product?.slug || booking.product?.id || booking.product_id}`}>
                          عرض المنتج
                        </Link>
                      </Button>
                      {(booking.status === 'confirmed' || booking.status === 'active') && (
                        <Button variant="default" asChild>
                          <Link href={`/bookings/${booking.id}`}>
                            تفاصيل الحجز
                          </Link>
                        </Button>
                      )}
                      {booking.status === 'active' && (
                        <Button variant="default" asChild>
                          <Link href={`/returns/new?booking=${booking.id}`}>
                            طلب إرجاع
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
        </div>
      </div>
    </div>
  );
}

