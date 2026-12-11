import { NextRequest, NextResponse } from "next/server";
import { isChargilyConfigured } from "@/lib/chargily";

/**
 * GET /api/payments/methods — تقرير طرق الدفع المتاحة (منقول من القديم).
 * بطاقة CIB/EDAHABIA عبر Chargily تُبلَّغ متاحة فقط عند تهيئة المفتاح،
 * والطرق اليدوية (بريدي موب / CCP / حوالة بنكية) قيد الإعداد.
 * لا يشترط تسجيل الدخول — عرض عام للزوار.
 */
export async function GET(_req: NextRequest) {
  try {
    const chargilyReady = isChargilyConfigured();

    const methods = [
      {
        id: "card",
        nameAr: "بطاقة بنكية (CIB / EDAHABIA)",
        available: chargilyReady,
        noteAr: chargilyReady
          ? "الدفع الفوري والمؤمَّن عبر بوابة Chargily Pay"
          : "بوابة الدفع غير مهيّأة حالياً — عطّل المحفظة كوسيلة سداد بديلة",
      },
      {
        id: "baridimob",
        nameAr: "بريدي موب (RIP)",
        available: false,
        noteAr: "الدفع عبر تطبيق بريدي موب — قريباً",
      },
      {
        id: "ccp",
        nameAr: "حساب بريدي (CCP)",
        available: false,
        noteAr: "إيداع مباشر في الحساب البريدي ثم تأكيد يدوي — قريباً",
      },
      {
        id: "bank",
        nameAr: "حوالة بنكية",
        available: false,
        noteAr: "تحويل بنكي مع إرفاق وصل التحويل — قريباً",
      },
    ];

    return NextResponse.json({ methods });
  } catch (e) {
    console.error("payment methods error:", e);
    return NextResponse.json(
      { error: "تعذّر جلب طرق الدفع — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
