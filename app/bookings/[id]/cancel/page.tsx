'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuthStore } from '@/lib/store';
import { hasAnyAuthSignal } from '@/lib/auth-helpers';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { CancellationPolicy } from '@/components/cancellation-policy';
import { api } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { XCircle } from 'lucide-react';

export default function CancelBookingPage() {
  const params = useParams();
  const router = useRouter();
  const { toast } = useToast();
  const { isAuthenticated } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [policyLoading, setPolicyLoading] = useState(true);
  interface CancellationPolicyData {
    fee_info: {
      fee_percentage: number;
      fee_amount: number;
      refund_amount: number;
      hours_until_start: number;
    };
    can_cancel: boolean;
    message: string;
  }

  const [policy, setPolicy] = useState<CancellationPolicyData | null>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!isAuthenticated && !hasAnyAuthSignal()) {
      router.replace(`/login?redirect=/bookings/${params.id}/cancel`);
      return;
    }

    const loadPolicy = async () => {
      const response = await api.get(`/bookings/${params.id}/cancellation-policy/`);

      // apiFetch never throws — check for error pattern
      if (response.status === 0 || response.data?.error) {
        toast({
          title: 'خطأ',
          description: response.data?.error || 'فشل تحميل سياسة الإلغاء',
          variant: 'destructive',
        });
        setPolicyLoading(false);
        return;
      }

      const data = response.data;
      // Normalize API shape to match CancellationPolicy component expectations
      const normalized: CancellationPolicyData = {
        fee_info: {
          fee_percentage: 100 - (data.refund_percentage ?? 100),
          fee_amount: (data.total_price || 0) - (data.refund_amount || 0),
          refund_amount: data.refund_amount || 0,
          hours_until_start: data.hours_until_start || 0,
        },
        can_cancel: data.can_cancel,
        message: data.policy || '',
      };
      setPolicy(normalized);
      setPolicyLoading(false);
    };

    loadPolicy();
  }, [params.id, isAuthenticated, router, toast]);

  const handleCancel = async () => {
    if (!policy?.can_cancel) {
      toast({
        title: 'خطأ',
        description: 'لا يمكن إلغاء هذا الحجز',
        variant: 'destructive',
      });
      return;
    }

    setLoading(true);
    const response = await api.post(`/bookings/${params.id}/cancel/`, { reason });

    if (response.status === 0 || response.data?.error) {
      toast({
        title: 'خطأ',
        description: response.data?.error || 'فشل إلغاء الحجز',
        variant: 'destructive',
      });
      setLoading(false);
      return;
    }

    toast({
      title: 'تم الإلغاء',
      description: 'تم إلغاء الحجز بنجاح. سيتم استرجاع المبلغ خلال 48 ساعة',
    });
    router.push('/dashboard/bookings');
    setLoading(false);
  };

  if (policyLoading) {
    return <div className="p-6">جاري التحميل...</div>;
  }

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-3xl font-bold">إلغاء الحجز</h1>
        <p className="text-muted-foreground">تأكد من قراءة سياسة الإلغاء قبل المتابعة</p>
      </div>

      {policy && (
        <CancellationPolicy
          feeInfo={policy.fee_info}
          canCancel={policy.can_cancel}
          message={policy.message}
        />
      )}

      {policy?.can_cancel && (
        <Card>
          <CardHeader>
            <CardTitle>سبب الإلغاء (اختياري)</CardTitle>
            <CardDescription>ساعدنا في تحسين الخدمة</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="reason">السبب</Label>
              <Textarea
                id="reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={4}
                placeholder="أخبرنا عن سبب الإلغاء..."
              />
            </div>

            <div className="flex gap-2">
              <Button onClick={handleCancel} disabled={loading} variant="destructive">
                {loading ? 'جاري الإلغاء...' : 'تأكيد الإلغاء'}
              </Button>
              <Button onClick={() => router.back()} variant="outline">
                إلغاء
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {!policy?.can_cancel && (
        <Card>
          <CardContent className="py-12 text-center">
            <XCircle className="w-12 h-12 mx-auto text-red-500 mb-4" />
            <p className="text-lg font-medium mb-2">لا يمكن إلغاء هذا الحجز</p>
            <p className="text-muted-foreground">{policy?.message}</p>
            <Button onClick={() => router.back()} className="mt-4">
              العودة
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}


