# خطة الدمج: الاحتفاظ بـ "إبرام الميثاق" وحذف "احجز.now"

## الهدف
إبقاء زر "إبرام الميثاق" (`SovereignCheckoutModal`) كمسار الحجز الوحيد في صفحة المنتج (`app/products/[id]/page.tsx`)، وحذف زر "احجز الآن" (`BookingWizard`) نهائياً من الصفحة ومن جميع ملفات جذوره وارتباطاته لتجنب تشويه واجهة المستخدم وتكرار المنطق.

## الملفات المتأثرة

### تعديل
| الملف | الإجراء |
|-------|--------|
| `app/products/[id]/page.tsx` | حذف زر "احجز الآن" (الشبح) وكل متعلقاته: استيراد `BookingWizard`، استيراد `useBookingStore`، استيراد `CalendarCheck` (إن لم يُستخدم في مكان آخر من الملف)، حالة `isBookingOpen`/`setBookingOpen`، سطر `const { setIsOpen: setBookingOpen, updateFormData } = useBookingStore();`، وكتلة الزر الشبح (السطور 254–269 تقريباً). الإبقاء على `SovereignCheckoutModal`، `isCheckoutOpen`، `handleReserve`، `handleSovereignConfirm`، `createBookingMutation`، وزر "إبرام الميثاق" الأساسي. |

### حذف نهائي (إن لم تُستخدم في مكان آخر)
| الملف | الإجراء |
|-------|--------|
| `components/booking/booking-wizard.tsx` | حذف من القرص |
| `components/booking/steps/date-step.tsx` | حذف من القرص |
| `components/booking/steps/config-step.tsx` | حذف من القرص |
| `components/booking/steps/verification-step.tsx` | حذف من القرص |
| `components/booking/steps/summary-step.tsx` | حذف من القرص |
| `components/booking/steps/payment-step.tsx` | حذف من القرص |
| `components/booking/success-view.tsx` | حذف من القرص |
| `lib/hooks/use-booking-store.ts` | حذف من القرص |

### مهام ما قبل الحذف (validation إلزامي)
قبل حذف أي ملف من مكونات `components/booking/` أو `lib/hooks/use-booking-store.ts`، البحث في جميع ملفات المشروع عن أي استيراد أو استخدام لـ `BookingWizard` أو `useBookingStore` أو أي من الخطوات الفرعية (`DateStep`, `ConfigStep`, إلخ) في صفحات أو عناصر أخرى غير `app/products/[id]/page.tsx`. إن وجد استخدام آخر، لا تُحذف الملفات المعنية بل تُزال فقط استدعاءات صفحة المنتج.

### خطوات التنفيذ (للوكيل المنفذ)
1. افتح `app/products/[id]/page.tsx`.
2. احذف استيراد `BookingWizard` (السطر 44).
3. احذف استيراد `useBookingStore` (السطر 45).
4. احذف استيراد `CalendarCheck` (السطر 46) إن لم يُستخدم في مكان آخر من نفس الملف.
5. احذف سطر `const { setIsOpen: setBookingOpen, updateFormData } = useBookingStore();` (حوالي السطر 51).
6. احذف حالة `isBookingOpen` ومنشئها `setIsBookingOpen` (البحث عن `useState` المتعلقة بفتح حجز البوكينغ).
7. احذف كتلة `SovereignButton variant="ghost"` الخاصة بـ "احجز الآن" (حوالي السطور 254–269).
8. تأكد من بقاء كل مما يلي بدون تعديل: `SovereignCheckoutModal` import، `isCheckoutOpen`، `setIsCheckoutOpen`، `handleReserve`، `handleSovereignConfirm`، `createBookingMutation`، وزر "إبرام الميثاق" (`variant="primary"`).
9. إن تأكدت من عدم استخدام مكونات `components/booking/` في أي مكان آخر، احذف المجلد كاملاً أو ملفاته الفردية.
10. إن تأكدت من عدم استخدام `useBookingStore` في أي مكان آخر، احذف `lib/hooks/use-booking-store.ts`.

### التحقق من الصحة (validation)
- `npx tsc --noEmit` → 0 أخطاء TypeScript.
- `npx eslint .` → 0 أخطاء و 0 تحذيرات.
- `npm run dev` → الخادم يعمل.
- `GET http://localhost:3000/` → 200.
- فتح صفحة أي منتج: ظهور زر "إبرام الميثاق" فقط وعدم ظهور زر "احجز.now".
- النقر على "إبرام الميثاق" يفتح `SovereignCheckoutModal` ويمر عبر خطوات المراجعة → التوقيع → الختم → النجاح.

### ملاحظات UX/UI
- يبقى زر واحد بارز (`variant="primary"`) مكتوب عليه "إبرام الميثاق"، يعكس الإحساس بالمسؤولية والسيادة لكل حالات الكراء سواء كانت بسيطة أو فاخرة.
- إزالة "احجز.now" تزيل التكرار والارتباك في قسم السعر والثقة (`Price & Trust Nexus`).

### قرار نهائي
الإبقاء على "إبرام الميثاق" وحذف "احجز.now" نهائياً من جذوره وارتباطاته.