# 7-c — Analytics Bridge (سجل العمل)

**المهمة:** نقل مسارات التحليلات من `_legacy_app/api/analytics/*` إلى التطبيق
النشِط (`src/`) + قسم «التحليلات والإيرادات» في واجهة النظام.

## الملفات المُنشأة/المُعدّلة

| الملف | المانح | ملاحظات |
|---|---|---|
| `src/app/api/analytics/admin/dashboard/route.ts` | `_legacy_app/api/analytics/admin/dashboard/route.ts` | GET — منقول حرفياً + مجاميع جسر 1-c |
| `src/app/api/analytics/admin/revenue/route.ts` | `_legacy_app/api/analytics/admin/revenue/route.ts` | GET — الحساب حرفياً كما في المانح |
| `src/app/api/analytics/admin/sales-report/route.ts` | `_legacy_app/api/analytics/admin/sales-report/route.ts` | GET — الحساب حرفياً كما في المانح |
| `src/app/api/analytics/daily/summary/route.ts` | `_legacy_app/api/analytics/daily/summary/route.ts` | GET — الحساب حرفياً كما في المانح |
| `src/app/api/analytics/products/top_products/route.ts` | `_legacy_app/api/analytics/products/top_products/route.ts` | GET — الحساب حرفياً كما في المانح |
| `src/app/api/analytics/events/route.ts` | `_legacy_app/api/analytics/events/route.ts` | POST + GET — تكييف التخزين (أدناه) |
| `src/views/system-view.tsx` | — | إضافة قسم «التحليلات والإيرادات» فقط (جسر 7-c) داخل AdminSections |

مسارات خارج النطاق (تتطلب خدمات خارجية) لم تُنقل كما طُلب:
`analytics/intelligence/report`، `analytics/live/activity`، `analytics/admin/report`.

## المقاييس (منقولة حرفياً من المانح)

- **dashboard:** totalUsers/totalProducts/totalBookings (count المانح)،
  completedRevenue (مجموع `totalPrice` حيث status=completed — «total_revenue»
  المانح)، active/pending/completedBookings (groupBy المانح)، activeProducts
  (`isAvailable: true`). **إضافات المهمة** (تعريفات مطابقة لمسار
  `/api/admin/bookings/stats` الحالي): totalVendors = `vendor.count()`،
  pendingRevenue/activeRevenue (مجاميع totalPrice حسب status)،
  thisMonth/lastMonthBookings (شهر تقويمي حالي/فائت بنافذة `gte/lt`) و
  growthPercent = `lastMonth > 0 ? round((this-last)/last*100) : 0`.
- **revenue:** نافذة `days` (افتراضي 30، مقيدة 1..365)؛ كل الحجوزات المكتملة
  `createdAt >= بداية النافذة`؛ تجميع يومي ISO مع تهيئة أصفار لكل أيام
  النافذة (منطق المانح حرفياً). الناتج: `[{ date, revenue, bookings }]`.
- **sales-report:** نفس النافذة؛ تجميع إيراد/عدد الحجوزات المكتملة حسب
  تصنيف المنتج، ترتيب تنازلي بالإيراد، `revenuePercentage` مقربة لعُشر
  بالمئة — كما في المانح.
- **daily/summary:** حجوزات/مستخدمون جدد اليوم (منذ 00:00 محلي)، إيراد
  اليوم (مكتملة اليوم)، المنتجات المتاحة، الحجوزات الجارية — كما في المانح.
- **top_products:** لكل منتج عدد الحجوزات المكتملة (`_count` المانح) ومجموع
  `totalPrice` لها؛ الترتيب حسب `metric=revenue|bookings|rating`
  (الافتراضي revenue)؛ أول 10.

## انحرافات عن المانح وأسبابها

1. **المغلف → bare JSON camelCase:** حذف `success/dignity_preserved/data`
   وتحويل `total_users` → `totalUsers` إلخ (اصطلاح التطبيق النشِط).
   `bookings_count` → `bookings` في revenue/sales-report/top_products
   (الشكل المطلوب في المهمة).
2. **الاستيثاق:** `getSessionFromRequest + db.user.findUnique` (المانح) →
   `getSessionUser(req)` (اصطلاح النشِط) مع نفس البرمجة: 401 بلا جلسة،
   و403 `«هذه التقارير للمشرفين فقط»` لغير admin/staff في المسارات
   الإدارية (dashboard/revenue/sales-report/daily/summary).
3. **events — بوابة الدور:** المهمة قالت «Auth optional (donor behavior)»
   لكن المانح نفسه **يتطلب جلسة** (`authRequiredResponse` بلا فحص دور).
   التزاماً بسلوك المانح حرفياً: POST/GET يتطلبان جلسة (401 مجهولاً)
   **بلا قيد دور** — أي مستخدم موثّق (حتى user@standard.dz) يستطيع تتبّع
   أحداثه (200)، بينما المسارات الإدارية الخمسة ترجع 403 له. لماذا لا
   «اختياري» فعلاً؟ لأن `ActivityLog.userId` حقل إلزامي بعلاقة بمستخدم —
   لا يمكن تخزين أحداث مجهولة دون اختراع صاحب وهمي.
4. **events — نموذج التخزين:** لا يوجد نموذج AnalyticsEvent في
   `prisma/schema.prisma`؛ النشِط يخزّن في `ActivityLog` (حقوله: userId/action/
   target/ip/createdAt — لا يوجد حقل details):
   - `action = analytics:<event>` (بادئة تسمّي أحداث التحليلات)
   - `target = JSON.stringify(metadata)` أو `null` إن غاب metadata
   - `ip = getClientIp(req)` (حقل متوفر فاستُثمر بدل إهماله)
   - جسم المهمة `{ event, metadata? }` بدل `{ event_type, target_id,
     metadata }` المانح — target_id المانح كان يخزَّن في `target` مباشرة؛
     هنا metadata نفسها تُخزَّن في `target` لأنها تحمل معلومات أكثر من
     معرّف واحد.
   - تحقق إضافي (غير موجود في المانح لأنه لم يخزّن metadata أصلاً):
     event نصي غير فارغ ≤ 100 حرف، metadata مسلسلة ≤ 2000 حرف، جسم JSON
     سليم — وإلا 400 برسالة عربية.
5. **events — درع المعدّل:** `checkCreateRateLimit(getClientIp(req))`
   (20/دقيقة/IP) على POST كما نصّت المهمة؛ و`checkGeneralRateLimit`
   (60/دقيقة/IP) على GET باصطلاح النشِط. المانح لم يكن له درع أصلاً.
6. **events GET:** نُقل أيضاً (جزء من ملف المانح) مع تكييف البادئة:
   يرجع صفوف ActivityLog الخاصة بمستخدم الجلسة حيث `action LIKE
   'analytics:%'` فقط، ويحلّ target إلى metadata عبر JSON.parse،
   وevent = ما بعد البادئة (المانح كان يرجع كل سجل نشاط المستخدم بلا
   فلترة بادئة). `?event=` يصفّي بالبادئة الكاملة.
7. **logger المانح** (`@/lib/logger` + console.warn للتتبّع) حُذف —
   المكتبة غير موجودة في النشِط؛ console.error على مسار الخطأ فقط
   (اصطلاح stats route الحالي). كذلك أخطاء 500 بنص عربي واحد
   (message_ar المانح) بدل الثنائية العربية/الإنجليزية.
8. **top_products — الشكل:** اقتُصر على `{ id, nameAr, bookings, revenue,
   rating }` كما حدّدت المهمة؛ حقول المانح التقديمية
   (slug/primary_image/price_per_day/is_premium/is_verified) حُذفت من
   الاستجابة (المقاييس نفسها — الحجوزات المكتملة وإيرادها والتقييم —
   منقولة حرفياً). nameAr حقل إلزامي في المخطط فسقط بديل `nameAr || name`.
9. **لا يوجد حقل** `event.targetId` في جسم POST النشِط — انظر 4.

## الواجهة — src/views/system-view.tsx

- قسم «التحليلات والإيرادات» (مكوّن `AnalyticsPanel`) يُعرض **آخر** أقسام
  الإدارة (`AdminSections`، المقيّدة أصلاً بـ admin/staff) — إلحاق فقط دون
  إعادة هيكلة الأقسام القائمة.
- يجلب بالتوازي: dashboard + revenue?days=30 + top_products +
  sales-report?days=30. سكيلتون أثناء التحميل، وخطأ عربي داخلي عند فشل
  أي طلب («تعذّر تحميل التحليلات — حاول مجدداً»).
- بلاطات (نمط بلاطات الملف نفسه داخل GlassPanel): الأعضاء/البائعون/
  المنتجات/الحجوزات/إيراد المكتمل/المعلّق/الجارٍ/نمو الشهر.
- قائمة RTL لإيراد آخر 10 أيام (تاريخ + مبلغ دج + عدد حجوزات) وقائمة
  المنتجات الأكثر طلباً (nameAr + حجوزات + إيراد دج + تقييم) — كلاهما
  `max-h-96 overflow-y-auto`، **بلا أي مكتبة رسوم**.
- رقائق ملخص تقرير المبيعات: إجمالي الفترة، عدد الحجوزات، النافذة،
  وأعلى 3 تصنيفات مع النسبة.
- لم تُعدّل أي ملفات محظورة (page.tsx/vendor-view/product-dialog/
  dashboard-view/wallet-view) ولم يُلمس `_legacy_app`.

## التحقق (أدلة فعلية)

- `bunx tsc --noEmit` → **exit 0**.
- `tail -60 dev.log` — لا أخطاء ترجمة من ملفاتي (طلبات
  `GET /api/analytics/... 200` و`POST /api/analytics/events 200/429`).
- مطابقة رخيصة مع قاعدة البيانات عبر Prisma مباشرة:
  users=5, vendors=7, products=21, bookings=16, completed=203840,
  pending=62920, active=0 — **مطابقة تماماً** لاستجابة dashboard.
  كذلك daily/summary: bookingsToday=7, usersToday=1 — مطابقة.

### حالات HTTP المقاسة (curl مع ملف تعريف)

| الطلب | admin@standard.dz | user@standard.dz | بلا جلسة |
|---|---|---|---|
| GET /api/analytics/admin/dashboard | **200** | **403** | **401** |
| GET /api/analytics/admin/revenue | **200** | **403** | **401** |
| GET /api/analytics/admin/sales-report | **200** | **403** | **401** |
| GET /api/analytics/daily/summary | **200** | **403** | **401** |
| GET /api/analytics/products/top_products | **200** | **200** (بلا قيد دور — سلوك المانح) | **401** |
| GET /api/analytics/events | **200** | **200** | **401** |
| POST /api/analytics/events (صالح) | — | **200** `{id, createdAt}` | **401** |
| POST events بلا event | — | **400** «نوع الحدث مطلوب» | — |
| POST events حدث 200 حرف | — | **400** «نوع الحدث طويل جداً — الحد الأقصى 100 حرف» | — |
| POST events جسم غير JSON | — | **400** «صيغة الطلب غير صالحة» | — |
| POST events metadata ‏2500 حرف | — | **400** «بيانات الحدث كبيرة جداً — الحد الأقصى 2000 حرف» | — |
| رشقة 25 POST متتابعة | — | **8×200 ثم 17×429** «عدد كبير من المحاولات — انتظر قليلاً ثم أعد المحاولة» | — |

- عيّنات: dashboard → `{"totalUsers":5,"totalVendors":7,...,
  "growthPercent":-22}`؛ sales-report → `{"periodDays":30,...,
  "totalRevenue":112000,"totalBookings":3,...}`؛ top_products →
  `[{"id":"cmrgc8pxt...","nameAr":"قفطان جزائري ملكي ذهبي","bookings":3,
  "revenue":144000,"rating":5}, ...]`؛ events GET بعد التتبّع →
  `{"events":[{"event":"page_view","metadata":{"view":"system",
  "tab":"analytics"}}],"total":9}`.
- بعد الرشقة، dashboard للمدير ظل **200** (درز المعدّل لا يمسّ القراءات).
- لا ملفات اختبار، لا إيموجي في الكود.

## الخطوات التالية المقترحة

- استخدام `POST /api/analytics/events` من الواجهة لتتبّع الأحداث
  (page_view/checkout_start...) ثم قراءتها بـ GET نفسه.
- دمج `/api/analytics/daily/summary` كبلاطة «اليوم» إذا طُلب لاحقاً.
