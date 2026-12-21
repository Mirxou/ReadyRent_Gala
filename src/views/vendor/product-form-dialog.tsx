"use client";

// حوار إضافة/تعديل المنتج — انبثاق من vendor-view: قيم النموذج كائن واحد
// (productForm)، التهيئة/التفاصيل، التصنيفات، التحقق، والحفظ.

/* ── قيم نموذج المنتج — كائن وحيد مصدر الحقيقة بدل 9 مستويات pf* منفصلة ── */
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Package } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { SovereignButton } from "@/shared/components/sovereign/sovereign-button";

interface ProductFormValues {
  nameAr: string;
  name: string;
  description: string;
  price: string;
  deposit: string;
  category: string;
  listingType: string;
  location: string;
  image: string;
}

const EMPTY_PRODUCT_FORM: ProductFormValues = {
  nameAr: "",
  name: "",
  description: "",
  price: "",
  deposit: "",
  category: "",
  listingType: "rental",
  location: "",
  image: "",
};

/* ══ حوار إضافة/تعديل المنتج — مُستخرج ══════
 * يملك: قيم النموذج (كائن productForm واحد)، تهيئة/جلب التفاصيل عند التعديل،
 * التصنيفات، التحقق، والحفظ (POST إنشاء / PATCH تحديث). الأب يحمل حالة الفتح فقط.
 * فشل تهيئة التعديل يبقى داخل الحوار (لا يُغلقه) ليبقى الخطأ مرئياً للمستخدم.
 * ══════════════════════════════════════════════════════════ */
export interface CatalogCategoryOption {
  id: string;
  nameAr: string;
  slug: string;
}
export interface AdminProductDetail {
  id: string;
  name: string;
  nameAr: string;
  description: string | null;
  pricePerDay: number;
  depositAmount: number;
  primaryImage: string | null;
  locationName: string | null;
  listingType: string;
  isAvailable: boolean;
  categoryId: string;
  images: unknown[];
}

export function ProductFormDialog({
  open,
  editingProductId,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  editingProductId: string | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (nameAr: string, isEdit: boolean) => void;
}) {
  const [form, setForm] = useState<ProductFormValues>(EMPTY_PRODUCT_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(editingProductId !== null);
  const [submitting, setSubmitting] = useState(false);
  const [categories, setCategories] = useState<CatalogCategoryOption[]>([]);
  const categoriesRequested = useRef(false);

  const update = (patch: Partial<ProductFormValues>) =>
    setForm((f) => ({ ...f, ...patch }));

  const loadCategories = useCallback(() => {
    fetch("/api/catalog")
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error ?? "خطأ");
        setCategories(payload?.categories ?? []);
      })
      .catch(() => {
        // فشل صامت — تُعاد المحاولة عند فتح الحوار مجدداً
      });
  }, []);

  // تهيئة عند التركيب: إضافة → فارغ (التركيب الشرطي يضمن بداية نظيفة)؛
  // تعديل → جلب تفاصيل المنتج من /api/products/admin/[id] (بلا setState متزامن —
  // المؤشر يبدأ true من useState وتنتهي في finally).
  useEffect(() => {
    if (!open) return;
    if (!categoriesRequested.current) {
      categoriesRequested.current = true;
      loadCategories();
    }
    if (!editingProductId) return;
    let cancelled = false;
    fetch(`/api/products/admin/${editingProductId}`)
      .then(async (res) => {
        const payload = (await res.json().catch(() => null)) as
          | (AdminProductDetail & { error?: string })
          | null;
        if (!res.ok || !payload) {
          throw new Error(payload?.error ?? "تعذّر تحميل بيانات المنتج");
        }
        return payload;
      })
      .then((p) => {
        if (cancelled) return;
        setForm({
          nameAr: p.nameAr ?? "",
          name: p.name ?? "",
          description: p.description ?? "",
          price: String(p.pricePerDay ?? ""),
          deposit: String(p.depositAmount ?? ""),
          category: p.categoryId ?? "",
          listingType: p.listingType === "sale" ? "sale" : "rental",
          location: p.locationName ?? "",
          image: p.primaryImage ?? "",
        });
      })
      .catch(() => {
        // يبقى داخل الحوار — لا إغلاق ولا رسالة خارجية (سلوك أبسط وخطأ مرئي)
        if (!cancelled) setFormError("تعذّر تحميل بيانات المنتج — تحقّق من الشبكة");
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, editingProductId, loadCategories]);

  // حفظ النموذج: إنشاء عبر POST أو تحديث عبر PATCH
  const handleSubmit = async () => {
    setFormError(null);
    const price = Number(form.price);
    if (!form.nameAr.trim()) {
      setFormError("اسم المنتج بالعربية مطلوب");
      return;
    }
    if (!Number.isInteger(price) || price <= 0) {
      setFormError("أدخل سعراً يومياً صحيحاً بالدينار (أكبر من صفر)");
      return;
    }
    let deposit: number | null = null;
    if (form.deposit.trim() !== "") {
      deposit = Number(form.deposit);
      if (!Number.isInteger(deposit) || deposit < 0) {
        setFormError("الوديعة يجب أن تكون عدداً صحيحاً غير سالب");
        return;
      }
    }
    if (!form.category) {
      setFormError("اختر تصنيفاً للمنتج");
      return;
    }
    setSubmitting(true);
    try {
      const body = {
        nameAr: form.nameAr.trim(),
        name: form.name.trim(),
        description: form.description.trim(),
        pricePerDay: price,
        depositAmount: deposit ?? undefined,
        categoryId: form.category,
        listingType: form.listingType,
        locationName: form.location.trim(),
        primaryImage: form.image.trim() || null,
      };
      const res = editingProductId
        ? await fetch(`/api/products/admin/${editingProductId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          })
        : await fetch("/api/products/admin", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(payload?.error ?? "تعذّر حفظ المنتج");
        return;
      }
      const savedName = payload?.nameAr ?? form.nameAr.trim();
      setForm(EMPTY_PRODUCT_FORM);
      onSaved(savedName, Boolean(editingProductId));
    } catch {
      setFormError("تعذّر الاتصال بالخادم — تحقّق من الشبكة");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setFormError(null);
        onOpenChange(o);
      }}
    >
      <DialogContent
        dir="rtl"
        className="max-h-[90vh] max-w-lg overflow-y-auto rounded-[32px] border-sovereign-gold/20 bg-sovereign-obsidian/95 p-6 text-white shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-2xl sm:p-8"
      >
        <DialogHeader dir="rtl">
          <DialogTitle className="text-right text-lg font-black text-white">
            {editingProductId ? "تعديل المنتج" : "إضافة منتج جديد"}
          </DialogTitle>
          <DialogDescription className="text-right text-xs font-bold text-white/40">
            الحقول المعلّمة بنجمة مطلوبة — الأسعار بالدينار الجزائري الكامل.
          </DialogDescription>
        </DialogHeader>

        {formError && (
          <p className="flex items-center gap-2 rounded-2xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-xs font-bold text-red-300">
            <AlertCircle className="h-4 w-4" />
            {formError}
          </p>
        )}

        {detailLoading ? (
          <Skeleton className="h-72 w-full rounded-[24px]" />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pf-name-ar" className="text-[11px] font-black text-white/60">
                الاسم بالعربية *
              </Label>
              <Input
                id="pf-name-ar"
                value={form.nameAr}
                onChange={(e) => update({ nameAr: e.target.value })}
                aria-label="اسم المنتج بالعربية"
                placeholder="مثال: خيمة قماشية أربع مقاعد"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-name" className="text-[11px] font-black text-white/60">
                الاسم اللاتيني (اختياري)
              </Label>
              <Input
                id="pf-name"
                dir="ltr"
                value={form.name}
                onChange={(e) => update({ name: e.target.value })}
                aria-label="اسم المنتج اللاتيني"
                placeholder="Canvas Tent 4P"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-price" className="text-[11px] font-black text-white/60">
                السعر اليومي (دج) *
              </Label>
              <Input
                id="pf-price"
                type="number"
                dir="ltr"
                inputMode="numeric"
                min={1}
                value={form.price}
                onChange={(e) => update({ price: e.target.value })}
                aria-label="السعر اليومي بالدينار"
                placeholder="2500"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-deposit" className="text-[11px] font-black text-white/60">
                الوديعة (دج)
              </Label>
              <Input
                id="pf-deposit"
                type="number"
                dir="ltr"
                inputMode="numeric"
                min={0}
                value={form.deposit}
                onChange={(e) => update({ deposit: e.target.value })}
                aria-label="مبلغ الوديعة بالدينار"
                placeholder="5000"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-black text-white/60">التصنيف *</Label>
              <Select value={form.category} onValueChange={(v) => update({ category: v })} dir="rtl">
                <SelectTrigger className="h-11 w-full rounded-xl border-white/10 bg-white/5 text-right text-xs text-white">
                  <SelectValue placeholder="اختر التصنيف" />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nameAr}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-black text-white/60">نوع الإدراج</Label>
              <Select value={form.listingType} onValueChange={(v) => update({ listingType: v })} dir="rtl">
                <SelectTrigger className="h-11 w-full rounded-xl border-white/10 bg-white/5 text-right text-xs text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="rental">للإيجار</SelectItem>
                  <SelectItem value="sale">للبيع</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-location" className="text-[11px] font-black text-white/60">
                الموقع (اختياري)
              </Label>
              <Input
                id="pf-location"
                value={form.location}
                onChange={(e) => update({ location: e.target.value })}
                aria-label="موقع المنتج"
                placeholder="الجزائر العاصمة"
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-image" className="text-[11px] font-black text-white/60">
                رابط الصورة الرئيسية (اختياري)
              </Label>
              <Input
                id="pf-image"
                dir="ltr"
                value={form.image}
                onChange={(e) => update({ image: e.target.value })}
                aria-label="رابط صورة المنتج"
                placeholder="https://..."
                className="h-11 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="pf-description" className="text-[11px] font-black text-white/60">
                الوصف (اختياري)
              </Label>
              <Textarea
                id="pf-description"
                value={form.description}
                onChange={(e) => update({ description: e.target.value })}
                aria-label="وصف المنتج"
                placeholder="وصف مختصر للمنتج وحالته وشروط الإيجار..."
                className="min-h-24 rounded-xl border-white/10 bg-white/5 text-xs text-white focus-visible:ring-sovereign-gold"
              />
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <SovereignButton
            variant="secondary"
            size="sm"
            disabled={submitting || detailLoading}
            onClick={() => onOpenChange(false)}
          >
            إلغاء
          </SovereignButton>
          <SovereignButton
            variant="primary"
            size="sm"
            isLoading={submitting}
            disabled={detailLoading}
            onClick={() => void handleSubmit()}
          >
            <Package className="h-4 w-4" />
            {editingProductId ? "حفظ التعديلات" : "إضافة المنتج"}
          </SovereignButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
