import { headers } from "next/headers";

// ═══════════════════════════════════════════════════════════════
// G3 — القاعدة العامة للروابط الخارجية (canonical / og / sitemap)
// أولوية صادقة: NEXT_PUBLIC_APP_URL ← NEXT_PUBLIC_BASE_URL ← أصل
// الطلب الحقيقي من ترويسات الوكيل (x-forwarded-host/proto ثم host)
// — نفس سلّم الأولويات في resolveAppBaseUrl لبريد إعادة التعيين
// (F2)، فلا يظهر للمستخدم رابط أساسي مختلف بين البريد والوسوم.
// headers() يجعل مستهلكها ديناميكياً (خادمي حي) — مقبول ومقصود:
// الصفحات العامة تُبنى بالطلب لا بالبناء.
// ═══════════════════════════════════════════════════════════════

export async function siteUrl(): Promise<URL> {
  const fromEnv =
    process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL;
  if (fromEnv) {
    try {
      return new URL(fromEnv);
    } catch {
      // قيمة بيئة معطوبة — نكمل إلى أصل الطلب بدل الانهيار
    }
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto") || "http";
  try {
    return new URL(`${proto}://${host}`);
  } catch {
    return new URL("http://localhost:3000");
  }
}
