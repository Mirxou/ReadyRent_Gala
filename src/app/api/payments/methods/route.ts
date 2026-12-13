import { NextRequest, NextResponse } from "next/server";
import { isChargilyConfigured } from "@/lib/chargily";
import { getEccpAccount } from "@/lib/payments/eccp";

/**
 * GET /api/payments/methods — تقرير قضبان الدفع المتاحين فعلياً.
 * كل قضيب يُبلَّغ بحالته الحقيقية من مزوّده:
 *   • بطاقة CIB/EDAHABIA عبر Chargily — متاحة عند تهيئة المفتاح،
 *     وإلا فبيئة الاختبار تدعم جلسة محاكاة مصرّحة بها.
 *   • حوالة بريدية e-CCP (بريد الجزائر / BaridiMob) — متاحة بتفاصيل
 *     حساب المنصة؛ في وضع live القيد بعد تحقق إداري من كشف الحساب.
 */
export async function GET(_req: NextRequest) {
  try {
    const chargilyReady = isChargilyConfigured();
    const eccpAccount = getEccpAccount();
    const isProduction = process.env.NODE_ENV === "production";

    const methods = [
      {
        id: "card",
        nameAr: "بطاقة بنكية (CIB / EDAHABIA)",
        provider: "Chargily Pay",
        available: chargilyReady || (!isProduction),
        rail: chargilyReady ? "live" : "sandbox",
        noteAr: chargilyReady
          ? "الدفع الفوري عبر بوابة Chargily Pay — القيد عبر webhook موقّعة"
          : "بيئة تجريبية: جلسة محاكاة حدث المزوّد (في الإنتاج يتطلب المفتاح)",
      },
      {
        id: "eccp",
        nameAr: "حوالة بريدية (e-CCP / BaridiMob)",
        provider: "بريد الجزائر",
        available: Boolean(eccpAccount),
        rail: eccpAccount?.mode ?? "unavailable",
        noteAr: eccpAccount
          ? eccpAccount.mode === "live"
            ? "تحويل إلى حساب المنصة البريدي بمرجع فريد — القيد بعد تحقق الإدارة من كشف الحساب"
            : "بيئة تجريبية: حوالة بمرجع فريد ووصل تحويل — تحقق تلقائي محاكى"
          : "القضيب البريدي غير مهيّأ في هذه البيئة",
      },
      {
        id: "baridimob",
        nameAr: "بريدي موب (RIP) — مباشر",
        provider: "بريد الجزائر",
        available: false,
        rail: "unavailable",
        noteAr: "الدفع المباشر عبر تطبيق بريدي موب — قيد الإعداد",
      },
      {
        id: "bank",
        nameAr: "حوالة بنكية (RIB)",
        provider: "بنك",
        available: false,
        rail: "unavailable",
        noteAr: "تحويل بنكي مع إرفاق وصل التحويل — قيد الإعداد",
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
