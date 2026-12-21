// ═══ STANDARD — حسابات نطاق التقييمات (المصدر الوحيد) ═══
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

/**
 * إعادة حساب متوسط تقييم المنتج بعد أي تغيير في تقييماته
 * (اعتماد/رفض/إنشاء) — مستدٍع واحد حالياً: مسار reviews/[id] بعد
 * تقليص مسار المجموعة؛ الدالة هنا ليبقى المسار رقيقاً ولتكون
 * الحسبة قابلة لإعادة الاستخدام عند توسيع نقاط الاستدعاء.
 */
export async function recalcProductRating(productId: string) {
  const agg = await db.review.aggregate({
    where: { productId, status: "approved" },
    _avg: { rating: true },
    _count: true,
  });
  const rating = agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : 0;
  // فشل التثبيت لا يُطمَس: يُسجل ويُعلَم حتى لا يؤكد المستدعي تقييماً
  // لم يُخزَّن (نفس شكل recomputeTrustScore — إشارة فشل صريحة).
  let persisted = true;
  await db.product
    .update({ where: { id: productId }, data: { rating } })
    .catch((e) => {
      persisted = false;
      logger.error("reviews", "rating persist failed for " + productId, e);
    });
  return { rating, count: agg._count, persisted };
}
