// ═══════════════════════════════════════════════════════════════
// G2 — مساعدات مزامنة الرابط (History API) — نقية وآمنة للعميل
// المستخدم الوحيد: src/app/page.tsx (الـSPA). كل الدوال محروسة
// بـ typeof window فلا تنفجر إن استُوردت خارج العميل، لكن العقد
// الرسمي: استدعاء داخل تأثيرات/معالجات على العميل فقط — أي قراءة
// رابط تحدث بعد التركيب (useEffect/المعالجات) فلا hydration
// mismatch ولا انحراف خادم/عميل في الـHTML الأولي.
// ═══════════════════════════════════════════════════════════════

/** قراءة بارامتر واحد من بحث الرابط الحالي — null عند الغياب. */
export function currentSearchParam(name: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}

/**
 * تعيين/حذف مجموعة بارامترات في الرابط الحالي بعملية تاريخية واحدة
 * (push = إدخال جديد — زر الرجوع يعود للقيم السابقة؛ replace = استبدال
 * صامت للمزامنات غير التاريخية كالحوارات). البارامترات غير المذكورة
 * تُحفظ كما هي؛ القيمة null تعني الحذف.
 */
export function applySearchParams(
  params: Record<string, string | null>,
  mode: "push" | "replace"
): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  for (const [name, value] of Object.entries(params)) {
    if (value === null) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
  }
  if (mode === "push") window.history.pushState({}, "", url);
  else window.history.replaceState({}, "", url);
}
