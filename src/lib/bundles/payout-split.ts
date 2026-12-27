// ═══════════════════════════════════════════════════════════════
// STANDARD — توزيع صافي مال الباقة على بائعيها (Phase E/E1)
// دوال خالصة بلا I/O — قابلة للاختبار في المللي ثانية.
//
// المشكلة التي تغلقها: حجز الباقة يُسوَّى عبر releaseEscrowCore بحجز
// واحد بلا منتج (productId=null) — قبل هذا الملف كان صافي المال
// (الكراء − عمولة المنصة) يبقى بلا دفتر توزيع: لا PayoutRecord لأي
// بائع، فمال البائعين يعلق منسوباً للمنصة بلا سند.
//
// القاعدة (غير قابلة للتفاوض): مجموع الحصص المُعادة === net حرفياً —
// لا دج زائد ولا ناقص (الفاحص المالي يقرأ دفاتر التحرير). التوزيع
// بنسبة سعر المنتج اليومي (الأيام تتلاشى من النسبة)، والكسور تُقارَّب
// لأسفل ثم يُوزَّع الباقي دج-بـدج على الحصص الأكبر أولاً بترتيب حتمي.
// منتجات بلا بائع (vendorId=null) تذهب حصتها إلى المنصة (bundle_vendorless)
// وتشارك في توزيع الباقي كحصة واحدة — فلا يضيع دج أبداً.
// ═══════════════════════════════════════════════════════════════

/** بند باقة مُقلَّص لما يهم التوزيع فقط. */
export interface BundleShareItem {
  /** null = منتج بلا بائع → حصته إلى المنصة. */
  vendorId: string | null;
  pricePerDay: number;
}

/** حصة بائع واحد من صافي الباقة. */
export interface BundleShare {
  vendorId: string;
  amount: number;
}

export interface BundleSplitResult {
  /** حصص البائعين بالترتيب الحتمي (الأكبر أولاً) — كل واحدة > 0. */
  vendorShares: BundleShare[];
  /** مجموع حصص المنتجات بلا بائع — يُسجَّل إيراداً للمنصة (bundle_vendorless). */
  vendorlessAmount: number;
}

/**
 * يوزّع net على بائعي بنود الباقة — المجموع يطابق net تماماً.
 * يرمي BUNDLE_SPLIT_INVALID_NET / BUNDLE_SPLIT_NO_ITEMS على مدخلات فاسدة
 * (المستدعي تحقّق قبلها؛ هذا حارس ثانٍ).
 */
export function splitBundleNet(net: number, items: BundleShareItem[]): BundleSplitResult {
  if (!Number.isInteger(net) || net <= 0) {
    throw new Error("BUNDLE_SPLIT_INVALID_NET");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("BUNDLE_SPLIT_NO_ITEMS");
  }

  // تجميع أسعار كل بائع (والمنصة للنقولات بلا بائع) بترتيب الورود
  const buckets = new Map<string, number>(); // key: vendorId ?? "__vendorless__"
  for (const item of items) {
    const key = item.vendorId ?? "__vendorless__";
    const price = Math.max(0, Math.round(item.pricePerDay ?? 0));
    buckets.set(key, (buckets.get(key) ?? 0) + price);
  }

  const totalPrice = [...buckets.values()].reduce((a, b) => a + b, 0);

  // أساس النسبة منعدم (منتجات بلا سعر) → كل الصافي إلى المنصة، لا قسمة على صفر
  if (totalPrice <= 0) {
    return { vendorShares: [], vendorlessAmount: net };
  }

  // الحصة الأرضية: floor لنسبة كل طرف (بائع أو منصة)
  const floorShares = new Map<string, number>();
  let distributed = 0;
  for (const [key, price] of buckets) {
    const share = Math.floor((net * price) / totalPrice);
    floorShares.set(key, share);
    distributed += share;
  }

  // الباقي دج-بـدج: الأكبر سعراً أولاً، والتعادل بترتيب الورود الأصلي
  const remainder = net - distributed;
  if (remainder > 0) {
    const ordered = [...buckets.entries()].sort((a, b) => b[1] - a[1]);
    let i = 0;
    for (let r = 0; r < remainder; r++) {
      const key = ordered[i % ordered.length][0];
      floorShares.set(key, (floorShares.get(key) ?? 0) + 1);
      i++;
    }
  }

  // تفكيك الحصص — صفر يُسقط (بائع حصة صفرية لا يحصل على PayoutRecord)
  const vendorShares: BundleShare[] = [];
  let vendorlessAmount = 0;
  for (const [key, amount] of floorShares) {
    if (amount <= 0) continue;
    if (key === "__vendorless__") {
      vendorlessAmount += amount;
    } else {
      vendorShares.push({ vendorId: key, amount });
    }
  }

  // حارس التطابق — مستحيل رياضياً لكن المال لا يُهمل حارساً
  const total = vendorShares.reduce((a, s) => a + s.amount, 0) + vendorlessAmount;
  if (total !== net) {
    throw new Error("BUNDLE_SPLIT_SUM_MISMATCH");
  }

  // الترتيب الحتمي الموثَّق: الأكبر أولاً (sort مستقر — التعادل بترتيب الورود)
  vendorShares.sort((a, b) => b.amount - a.amount);

  return { vendorShares, vendorlessAmount };
}
