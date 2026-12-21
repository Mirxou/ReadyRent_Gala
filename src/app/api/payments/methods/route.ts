import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { isChargilyConfigured } from "@/lib/payments/chargily";

/**
 * GET /api/payments/methods — تقرير بوابة الدفع الوحيدة (Chargily Pay).
 * كل وسائل الدفع الإلكتروني في الجزائر (CIB / EDAHABIA) تمر عبر
 * مزوّد واحد — لا قضيب موازٍ ولا تشتيت في مسار المال.
 * البوابة تُبلَّغ بحالتها الحقيقية: live عند تهيئة المفتاح، وإلا
 * فبيئة الاختبار تدعم جلسة محاكاة مصرّحة بها (ممنوعة في الإنتاج).
 */
export async function GET(_req: NextRequest) {
  try {
    const chargilyReady = isChargilyConfigured();
    const isProduction = process.env.NODE_ENV === "production";

    const methods = [
      {
        id: "card",
        nameAr: "بطاقة بنكية (CIB / EDAHABIA)",
        provider: "Chargily Pay",
        available: chargilyReady || !isProduction,
        rail: chargilyReady ? "live" : "sandbox",
        noteAr: chargilyReady
          ? "الدفع الفوري عبر بوابة Chargily Pay — القيد عبر webhook موقّعة"
          : "بيئة تجريبية: جلسة محاكاة حدث المزوّد (في الإنتاج يتطلب المفتاح)",
      },
    ];

    return NextResponse.json({
      gateway: "Chargily Pay",
      policy: "single-gateway",
      methods,
    });
  } catch (e) {
    logger.error("api/api/payments/methods", "payment methods error:", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json(
      { error: "تعذّر جلب طرق الدفع — حاول لاحقاً" },
      { status: 500 }
    );
  }
}
