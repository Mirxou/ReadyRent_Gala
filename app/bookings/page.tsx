'use client';

// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — /bookings (حجوزاتي)
// ═══════════════════════════════════════════════════════════════
// صفحة قائمة حجوزات المستخدم. كانت 404 سابقاً (لم تكن موجودة أصلاً).
// الحماية: middleware + SovereignAuthGate (فحص Bearer/cookie المتزامن
// أدناه يمنع وميض إعادة التوجيه خلال فترة ترطيب Zustand فقط).

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuthStore } from '@/lib/store';
import { hasAnyAuthSignal } from '@/lib/auth-helpers';
import { authFetch } from '@/lib/token-store';
import { GlassPanel } from '@/shared/components/sovereign/glass-panel';
import { SovereignButton } from '@/shared/components/sovereign/sovereign-button';
import { SovereignGlow } from '@/shared/components/sovereign/sovereign-sparkle';
import { formatNumber } from '@/lib/utils';
import {
  CalendarDays, ChevronLeft, Clock, CreditCard, Loader2,
  Package, ShieldCheck, Sparkles,
} from 'lucide-react';

interface BookingItem {
  id: string;
  product_name: string | null;
  product_image: string | null;
  start_date: string;
  end_date: string;
  total_price: number;
  status: string;
  escrow_status: string;
  quantity: number;
  created_at: string;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: { label: 'قيد المراجعة', cls: 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20' },
  confirmed: { label: 'مؤكد', cls: 'bg-sovereign-gold/10 text-sovereign-gold border-sovereign-gold/20' },
  active: { label: 'قيد التنفيذ', cls: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' },
  completed: { label: 'مكتمل', cls: 'bg-muted text-muted-foreground border-border' },
  cancelled: { label: 'ملغي', cls: 'bg-red-500/10 text-red-500 border-red-500/20' },
};

const ESCROW_META: Record<string, { label: string }> = {
  none: { label: 'بدون ضمان' },
  held: { label: 'الضمان محتجز' },
  released: { label: 'الضمان مُفرج' },
  refunded: { label: 'الضمان مسترد' },
};

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { label: status, cls: 'bg-muted text-muted-foreground border-border' };
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${meta.cls}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {meta.label}
    </span>
  );
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ar-DZ', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return iso;
  }
}

export default function BookingsPage() {
  const router = useRouter();
  const { isAuthenticated } = useAuthStore();
  const [bookings, setBookings] = useState<BookingItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // حاجز المصادقة — فحص متزامن من localStorage (قناة Bearer + جلسة محفوظة)
  // حتى لا يُقذف المستخدم المسجل دخوله إلى /login خلال سباق ترطيب Zustand.
  useEffect(() => {
    if (!isAuthenticated && !hasAnyAuthSignal()) {
      router.push('/login?redirect=/bookings');
      return;
    }
    authFetch('/api/bookings', { credentials: 'include' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && Array.isArray(d.data)) setBookings(d.data);
        else setBookings([]);
      })
      .catch(() => {
        setBookings([]);
        setError('تعذر تحميل الحجوزات — تحقق من الاتصال');
      });
  }, [isAuthenticated, router]);

  const list = bookings ?? null;
  const total = list?.length ?? 0;
  const active = list?.filter((b) => b.status === 'confirmed' || b.status === 'active').length ?? 0;
  const spend = list?.reduce((s, b) => s + (Number(b.total_price) || 0), 0) ?? 0;

  return (
    <div className="min-h-screen bg-sovereign-obsidian text-sovereign-white font-arabic pt-28 pb-20 px-4 md:px-8" dir="rtl">
      {/* توهج خلفي */}
      <div className="absolute inset-x-0 top-0 -z-10 h-[500px] bg-sovereign-gold/5 blur-[160px] rounded-b-[100%] pointer-events-none" />

      <div className="max-w-5xl mx-auto space-y-8">
        {/* الترويسة */}
        <div className="animate-fade-up flex items-end justify-between gap-4 flex-wrap">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.35em] text-sovereign-gold/60 mb-2">
              STANDARD Sovereignty
            </p>
            <h1 className="text-3xl md:text-4xl font-black">حجوزاتي</h1>
            <p className="text-muted-foreground mt-2 text-sm">
              كل عقود الكراء الخاصة بك في مكان واحد — بشفافية الضمان السيادي.
            </p>
          </div>
          <Link href="/marketplace">
            <SovereignButton variant="primary" size="md">
              <Sparkles className="w-4 h-4" />
              اكتشف المزيد
            </SovereignButton>
          </Link>
        </div>

        {/* الإحصاءات */}
        <div className="animate-fade-up grid grid-cols-1 sm:grid-cols-3 gap-4">
          <GlassPanel className="p-6 rounded-3xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-sovereign-gold/10 border border-sovereign-gold/20 flex items-center justify-center">
                <Package className="w-5 h-5 text-sovereign-gold" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">إجمالي الحجوزات</p>
                <p className="text-2xl font-black">{formatNumber(total)}</p>
              </div>
            </div>
          </GlassPanel>
          <GlassPanel className="p-6 rounded-3xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                <CalendarDays className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">حجوزات نشطة</p>
                <p className="text-2xl font-black">{formatNumber(active)}</p>
              </div>
            </div>
          </GlassPanel>
          <GlassPanel className="p-6 rounded-3xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-sovereign-gold/10 border border-sovereign-gold/20 flex items-center justify-center">
                <CreditCard className="w-5 h-5 text-sovereign-gold" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">إجمالي الإنفاق</p>
                <p className="text-2xl font-black">{formatNumber(spend)} <span className="text-sm font-bold">دج</span></p>
              </div>
            </div>
          </GlassPanel>
        </div>

        {/* القائمة */}
        {list === null && !error ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="w-14 h-14 text-sovereign-gold/50 animate-spin" />
          </div>
        ) : error ? (
          <GlassPanel className="p-10 rounded-3xl text-center">
            <p className="text-muted-foreground">{error}</p>
          </GlassPanel>
        ) : list && list.length === 0 ? (
          <GlassPanel className="p-14 rounded-3xl text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-full bg-sovereign-gold/10 border border-sovereign-gold/20 flex items-center justify-center">
              <CalendarDays className="w-8 h-8 text-sovereign-gold/60" />
            </div>
            <h2 className="text-xl font-black">لا توجد حجوزات بعد</h2>
            <p className="text-muted-foreground text-sm max-w-md mx-auto">
              ابدأ رحلتك السيادية — اكرِ ما تحتاجه من نخبة المنتجات والخدمات.
            </p>
            <Link href="/marketplace">
              <SovereignButton variant="primary" size="lg">تصفح السوق السيادي</SovereignButton>
            </Link>
          </GlassPanel>
        ) : (
          <div className="space-y-4">
            {list?.map((b, i) => (
              <SovereignGlow key={b.id} color="gold">
                <div
                  className="animate-fade-up group bg-card border border-border rounded-3xl p-5 md:p-6 flex flex-col md:flex-row md:items-center gap-5 hover:border-sovereign-gold/20 transition-colors"
                  style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}
                >
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center gap-3 flex-wrap">
                      <StatusBadge status={b.status} />
                      {b.escrow_status !== 'none' && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <ShieldCheck className="w-3.5 h-3.5 text-sovereign-gold/70" />
                          {ESCROW_META[b.escrow_status]?.label ?? b.escrow_status}
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg font-black leading-snug">
                      {b.product_name || 'حجز سيادي'}
                    </h3>
                    <div className="flex items-center gap-4 flex-wrap text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarDays className="w-3.5 h-3.5" />
                        {fmtDate(b.start_date)} → {fmtDate(b.end_date)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        أُنشئ {fmtDate(b.created_at)}
                      </span>
                      {b.quantity > 1 && (
                        <span className="inline-flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5" />
                          ×{b.quantity}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex md:flex-col items-center md:items-end gap-3 md:text-left">
                    <p className="text-xl font-black text-sovereign-gold">
                      {formatNumber(Number(b.total_price) || 0)} <span className="text-xs">دج</span>
                    </p>
                    <Link href={`/bookings/${b.id}`}>
                      <SovereignButton variant="secondary" size="sm">
                        تفاصيل الحجز
                        <ChevronLeft className="w-4 h-4" />
                      </SovereignButton>
                    </Link>
                  </div>
                </div>
              </SovereignGlow>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
