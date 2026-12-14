# 14 — تدقيق تفويض المدفوعات: المصادر الرسمية (GitHub) + جرد الطبقة المالية

> **الغرض**: الوثيقة المرجعية الدائمة لقرار معماري مؤسِّس: **كل عملية مالية معقّدة مُسنَدة للجهات المختصة مباشرة** (Chargily Pay للبطاقات، e-CCP للحوالة البريدية) — المنصة لا تحمل منطقًا ماليًا داخليًا.
>
> **هذه الوثيقة تجيب على سؤالين اثنين**:
> 1. هل المصادر الرسمية للجهتين مفتوحة المصدر على GitHub وموصى بها؟ (تدقيق مصادر حي)
> 2. هل كل مسار دفع/محفظة في الكود يفوّض للجهات فعلًا بلا منطق مالي داخلي متبقٍّ؟ (جرد كامل)
>
> **الخام**: 8 بحوث حيّة محفوظة في `docs/production-plan/research-v4-github-official/*.json` + `_index.json` (سكربت `scripts/research-github-official.mjs`)، إضافة لقراءة سابقة مباشرة لـ README الـSDK الرسمي عبر GitHub raw (موثّقة في worklog).
>
> **القاعدة الذاكرية**: عند أي قرار دفع/محفظة مستقبلي — ارجع لهذه الوثيقة. حدِّثها عند أي تغيير في مزوّد أو مسار.

---

## 1) Chargily Pay — الحكم: ✅ رسمي، مفتوح المصدر، موصى به ومُدمَج حسب الأصول

### 1-أ) المصادر الرسمية (مُتحقَّق من الخام الحي)

| المصدر | الرابط | الحالة |
|---|---|---|
| منظمة GitHub الرسمية | `github.com/Chargily` | ✅ موجودة ونشطة — كل مستودعات `chargily-pay-*` رسمية من المؤسسة نفسها |
| SDK JavaScript الرسمي (V2) | `github.com/Chargily/chargily-pay-javascript` — حزمة npm `@chargily/chargily-pay` | ✅ وهي التي نستعملها في `package.json` (v2.1.0) |
| SDKs رسمية أخرى | python, csharp, java, go, NestJS, `chargily-epay-next-js`, `chargily-epay-react-js`, Odoo | ✅ كلها تحت المنظمة الرسمية (github.com/orgs/Chargily/repositories) |
| الوثائق الرسمية V2 | `dev.chargily.com/pay-v2/*` (introduction, create-a-checkout, webhooks, handle-webhooks, account-verification) | ✅ Checkout مُستضاف عبر `https://pay.chargily.net/test/api/v2/checkouts` (وضع اختبار) + ويب هوكس موقّعة |
| البنية التحتية | CIB عبر **SATIM** (محوّل الدفع الوطني الجزائري) و **EDAHABIA عبر بريد الجزائر** | ✅ Chargily يغلّف الاثنين (dzbuild.com: «SATIM: Algeria's national payment switch infrastructure») |
| التبني المجتمعي | DevCloud شريك تكامل رسمي · خيط r/algeriatech للمقارنة الصادقة (Chargily/SlickPay/SofizPay/SATIM) · MCP server رسمي · مؤتمر African Startup Conference بالجزائر | ✅ تبنٍّ حيّ ونقاش مجتمعي صحي |

### 1-ب) تدقيق تكاملنا الفعلي (`src/lib/chargily.ts`)

- نستدعي **SDK الرسمي حصرًا**: `ChargilyClient` لإنشاء Checkout مُستضاف (عملة dzd، success/failure URLs، metadata بالدفعة والحجز) و`verifySignature` لويب هوك HMAC — **لا REST يدوي مكتوب ذاتيًا**.
- **وضع «غير مُهيّأ» صريح**: غياب `CHARGILY_API_KEY` في dev → السداد يتحول للمحفظة (wallet fallback) — مطابق لتصميم docs الرسمية (وضع test يحتاج حسابًا مُنشأ؛ الويب هوك محليًا يحتاج ngrok — ملاحظة تشغيلية مستقبلية).
- **حراس صارمة** في `api/wallet/topup/confirm`: بطاقة ببوابة مُهيّأة = 409 «تُسوّى حصرًا عبر webhook موقّعة»؛ NODE_ENV=production بلا بوابة = 503 «لا محاكاة في الإنتاج».

**درجة الثقة النهائية: موثوقة بالكامل — إدماجنا مطابق لمسار SDK الرسمي V2 بلا انحراف.**

---

## 2) e-CCP (الحوالة البريدية عبر بريد الجزائر) — الحكم الصادق: ⚠️ لا واجهة برمجية رسمية مفتوحة — تصميمنا اليدوي-المُتحقَّق هو المسار الصحيح الوحيد اليوم

### 2-أ) ما وجده التدقيق الحي (أمانة كاملة)

| الادعاء/الأداة | الحقيقة من الخام | الدلالة |
|---|---|---|
| واجهة e-CCP عامة رسمية | **غير موجودة** — لا مستودع رسمي لبريد الجزائر على GitHub (بحث `poste-algerie-open-api` أعاد مستودعات غير ذات صلة) | لا يمكن «ربط API» بـ e-CCP اليوم |
| BaridiMob API رسمية | خيط Reddit حي: «أعمل على مشروع وأحتاج دمج خدمات Baridimob… أصعب ما أجده…» — المجتمع يبحث ولا يجد | نفس الخلاصة: لا API عامة |
| **WadieaPay** (`wadieapay.com`) | مفتوح المصدر طرفي «يقبل دفع BaridiMob» — جوهره: **SDK يدخل حساب BaridiMob الخاص بك ويؤتمت الجلسة** | ⛔ **غير رسمي = أتمتة حساب لا واجهة مزوّد** — هشّة (تغيير واجهة بريد الجزائر يكسرها)، وغير معتمدة لمال حقيقي — **مرفوضة لاستخدامنا** |
| API بريد الجزائر للمطورين (dzbuild) | «ولّد رابط دفع لكل طلب أو ادمج عبر API بريد الجزائر للمطورين. حدّها: تتطلب توليد رابط يدويًا لكل طلب» | إشارة لقدرة روابط دفع محدودة — ليست PSP بويب هوك؛ تُرصد مستقبلًا |
| **Chargily EDAHABIA** | EDAHABIA بطاقة بريد الجزائر الإلكترونية **مدعومة داخل Chargily نفسه** | نفس الشبكة البريدية متاحة **إلكترونيًا عبر مسارنا الموثوق** (1-أ) لمن يملك البطاقة |

### 2-ب) قرارنا المعماري (كما هو في الكود — `src/lib/payments/eccp.ts`)

التصميم الحالي هو **التعبير الصحيح الوحيد عن غياب API رسمية**:
1. حساب المنصة البريدي (CCP + مفتاح RIP) من متغيرات البيئة (`ECCP_HOLDER_NAME/ACCOUNT_NUMBER/RIP_KEY`).
2. **مرجع دفع فريد لكل تعبئة** (`SR-ECP-XXXXXX` بأبجدية بلا ملتبسات) يضعه المستخدم في بيان الحوالة البريدية.
3. **وصل التحويل** يقدّمه المستخدم → التحقق (sandbox: محاكاة مصنّفة / live: تحقق إداري مقابل كشف الحساب البريدي) — **القيد لا يحدث قبل التحقق مهما يكن** (`settle.ts` يُدعى من `eccp_admin`/`eccp_auto` فقط).
4. وضع live بلا متغيرات كاملة = القضيب **غير متاح** (لا سقوط صامتًا) — `getEccpAccount` يرجع null.

**مراقبة مستقبلية (مُدرجة في هذه الوثيقة عمدًا)**: (أ) أي إطلاق API/ويب هوك رسمية من بريد الجزائر → ترقية القضيب فورًا؛ (ب) من يملك EDAHABIA يُوجَّه لبوابة Chargily (نفس البريد، إلكترونيًا، موثوق)؛ (ج) WadieaPay وأمثالها (أتمتة حساب) محظورة على مسار المال الحقيقي — مسموح بها فقط كأداة تشغيل إدارية داخلية إن لزم مستقبلًا بقرار منفصل.

---

## 3) جرد طبقة المحفظة/الدفع — كل مسار مالي في `src/app/api` (البند 3 كاملًا)

> **مبدأ الفحص**: كل دينار يدخل المحفظة عبر **ممر واحد** `settlePaymentToWallet` (`src/lib/payments/settle.ts`) — ذرّي، idempotent (قفل `pending→completed` داخل معاملة)، المبلغ يُقرأ من سجل الدفعة الخادمي لا من العميل، ويُستدعى حصرًا من: (1) ويب هوك Chargily موقّعة HMAC، (2) تأكيد e-CCP، (3) `sandbox_card` مصنّف (ممنوع مع بوابة مُهيّأة 409 / بالإنتاج 503).

| المسار (route.ts) | يستدعي | الحكم |
|---|---|---|
| `payments/chargily/checkout` | `createChargilyCheckout` (SDK الرسمي) | ✅ تفويض خالص |
| `payments/webhook` | `verifyChargilyWebhookSignature` (SDK) → `settlePaymentToWallet` | ✅ التفويض + الممر الوحيد |
| `wallet/topup` | `getEccpAccount` + `generateEccpReference` أو `createChargilyCheckout` | ✅ تفويض خالص (إنشاء نية دفع بلا قيد) |
| `wallet/topup/confirm` | `isValidTransferRef` → `settlePaymentToWallet` بمصدر `eccp_auto/eccp_admin/sandbox_card` بالحراس الثلاثة (409 بوابة مهيأة / 503 إنتاج / فشل آمن) | ✅ الممر الوحيد بحراس كاملة |
| `wallet/withdraw` | معاملة ذرّية داخلية (decrement بشرط رصيد) | ✅ حركة محفظة داخلية — لا مال مزوّد |
| `wallet/transfer` | معاملة ذرّية داخلية (decrement/increment بشرط) | ✅ نفسه |
| `wallet` (رصيد وسجل) | قراءات فقط | ✅ |
| `bookings/[id]/release-escrow` + `refund-escrow` | `releaseEscrow` / `refundEscrowAdmin` في `lib/booking-core` | ✅ منطق الضمان مركزي مُدقَّق لا في المسارات |
| `bookings` + `bookings/cart` | `lib/booking-core` / `booking-create` | ✅ |
| `vendors/payout-requests` + `subscriptions/subscribe` + `insurance/purchase` + `bundles/[id]/book` | عبر مسارات مركزية مع معاملات ذرّية | ✅ |

**النتيجة**: صفر منطق مالي داخلي مرتجل — لا قيد رصيد خارج `settlePaymentToWallet` للداخل، ولا arithmetic رصيد خارج معاملات decrement/increment الحارسة. الطبقة «الرقيقة» المُفوَّضة (thin delegation) مكتملة كما طلب المستخدم.

---

## 4) ملاحظات تشغيلية من التدقيق

1. **اختبار الويب هوك محليًا**: docs الرسمية تنص أن Chargily لا يرسل الويب هوك لخادم محلي — عند إدماج الاختبار الشامل استعمل نفقًا عامًا (ngrok أو مكافئ) — وثّقت هنا كي لا تُنسى.
2. **قبل وضع live**: خطوة KYC رسمية إلزامية في Chargily (`account-verification`) — مقيّدة بخطة المرحلة 3 في 00-MASTER-PLAN.
3. **انحدار `.env` المتكرر**: كل إعادة إقلاع حاوية تمحو `.env` — القاعدة الموثّقة في `.env.example` (أعد DATABASE_URL + NEXTAUTH_SECRET عشوائي + اترك CHARGILY_API_KEY فارغًا عمدًا في dev).
4. **ECCP env vars** (`ECCP_MODE/HOLDER_NAME/ACCOUNT_NUMBER/RIP_KEY`) غير مطلوبة في dev — sandbox حساب تجريبي مدمج؛ الإنتاج فقط.

---

## 5) الربط بسلسلة المراجع

- زوج المصفوفات: `12-COMPETITIVE-MATRIX.md` (محلي/إقليمي) + `13-GLOBAL-APPS-MATRIX.md` (عالمي) — بند التطوير رقم (1) فيهما («تفعيل مفاتيح Chargily/eCCP») يجد هنا **الأساس المرجعي** لما يلزم عند التفعيل.
- `04-PAYMENT-LEGAL-ALGERIA.md` — السياق القانوني للبوابات الجزائرية.
- `GAP-MATRIX.md` / `08-FEATURES-AUDIT.md` — خط الأساس الوظيفي.
