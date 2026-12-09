'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { getStoredUser, hasAnyAuthSignal } from '@/lib/auth-helpers';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Search, Plus, Edit, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import Link from 'next/link';

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export default function AdminProductsPage() {
  const router = useRouter();
  const { user, isAuthenticated } = useAuthStore();
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isAuthenticated && !hasAnyAuthSignal()) {
      router.push('/login');
      return;
    }
    const effectiveRole = user?.role ?? getStoredUser()?.role;
    if (effectiveRole !== 'admin' && effectiveRole !== 'staff') {
      router.push('/panel');
    }
  }, [isAuthenticated, user, router]);

  const { data: products, isLoading, isError } = useQuery({
    queryKey: ['admin-products'],
    queryFn: async () => {
      const res = await adminApi.getAllProducts();
      // Check sovereign_halt or API failure
      if (res?.status === 0 || res?.meta?.failed || (res?.data as Record<string, unknown>)?.success === false) {
        throw new Error(String((res?.data as Record<string, unknown>)?.message_en || (res?.data as Record<string, unknown>)?.message_ar || 'حدث خطأ أثناء جلب المنتجات'));
      }
      const data = res?.data;
      if (!Array.isArray(data)) return [];
      return data;
    },
    enabled: isAuthenticated && (user?.role === 'admin' || user?.role === 'staff'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteProduct(id),
    onMutate: () => { setDeleteTarget(null); },
    onSuccess: (res) => {
      // Check sovereign_halt (network error / 503)
      if (res?.status === 0 || res?.meta?.failed) {
        toast.error(String((res?.data as Record<string, unknown>)?.message_ar || 'حدث خطأ أثناء حذف المنتج'));
        return;
      }
      // Check API-level failure (409 active bookings, 403 forbidden, etc.)
      if ((res?.data as Record<string, unknown>)?.success === false) {
        toast.error(String((res?.data as Record<string, unknown>)?.message_en || (res?.data as Record<string, unknown>)?.message_ar || 'حدث خطأ أثناء حذف المنتج'));
        return;
      }
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      toast.success('تم حذف المنتج بنجاح');
    },
  });

  if (!isAuthenticated || (user?.role !== 'admin' && user?.role !== 'staff')) {
    return null;
  }

  const productList = Array.isArray(products) ? products : [];
  const filteredProducts = productList.filter((product: Record<string, unknown>) => {
    if (search) {
      const searchLower = search.toLowerCase();
      return (
        (product.name_ar as string)?.toLowerCase().includes(searchLower) ||
        (product.name as string)?.toLowerCase().includes(searchLower) ||
        (product.description_ar as string)?.toLowerCase().includes(searchLower)
      );
    }
    return true;
  });

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold mb-2">إدارة المنتجات</h1>
          <p className="text-muted-foreground">عرض وإدارة جميع المنتجات</p>
        </div>
        <Button asChild>
          <Link href="/admin/products/new">
            <Plus className="h-4 w-4 mr-2" />
            إضافة منتج جديد
          </Link>
        </Button>
      </div>

      <Card className="mb-6">
        <CardContent className="pt-6">
          <div className="relative">
            <Search className="absolute right-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="البحث في المنتجات..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pr-10"
            />
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="text-center py-12">
          <p className="text-muted-foreground">جاري تحميل المنتجات...</p>
        </div>
      ) : isError ? (
        <div className="text-center py-12">
          <p className="text-destructive">حدث خطأ أثناء تحميل المنتجات. حاول مرة أخرى.</p>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-muted-foreground">{search ? 'لا توجد نتائج للبحث' : 'لا توجد منتجات بعد'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredProducts.map((product: Record<string, unknown>) => (
            <Card key={product.id as string}>
              <CardHeader>
                <div className="flex items-start justify-between">
                  <CardTitle className="text-lg">{(product.name_ar as string) || (product.name as string)}</CardTitle>
                  <Badge variant={(product.is_available as boolean) ? 'default' : 'secondary'}>
                    {product.is_available ? 'متاح' : 'غير متاح'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 mb-4">
                  <p className="text-sm text-muted-foreground">
                    الفئة: {((product.category as Record<string, unknown>)?.name_ar as string) || '-'}
                  </p>
                  <p className="text-lg font-bold">
                    {Number((product.daily_rate as number) || (product.price_per_day as number)).toFixed(0)} دج/يوم
                  </p>
                  {(product.is_featured as boolean) && (
                    <Badge variant="outline">مميز</Badge>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" asChild>
                    <Link href={`/admin/products/new?editId=${product.id}`}>
                      <Edit className="h-4 w-4 mr-2" />
                      تعديل
                    </Link>
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setDeleteTarget({ id: product.id as string, name: (product.name_ar as string) || (product.name as string) || '' })}
                    disabled={deleteMutation.isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف المنتج</AlertDialogTitle>
            <AlertDialogDescription>
              هل أنت متأكد من حذف &quot;{deleteTarget?.name}&quot;؟ لا يمكن التراجع عن هذا الإجراء.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              حذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
