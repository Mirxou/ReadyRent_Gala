# LIVE_VERIFICATION_REPORT.md

**المهمة**: تشغيل تحقق حي آمن معزول لإغلاق آخر 3 ثغرات وقت تشغيل + فحص الاندماج.
**التاريخ**: 2026-12-26 | **المنفِّذ**: وضع التحقق الحي (IDE)
**القاعدة المعلنة**: `main @ db48ca7` — **القاعدة الفعلية أثناء التشغيل**: `main @ 03b7432`
**فارق القاعدتين**: فرق واحد فقط `ARCHITECTURAL_DEEP_DIVE.md` (+367 سطراً، `git diff --stat db48ca7..03b7432`) — صفر ملفات مصدر/إعداد. الإثبات السلوكي: متكافئ.

## قواعد العزل — كلها محترمة ومثبتة

| قاعدة | الدليل |
|---|---|
| لا تعديل مصادر/إعدادات/فروع | `git status --porcelain` = 0 بعد كل المراحل؛ البناء تم داخل نسخة معزولة `/tmp/rente-verify/app` (rsync بدون `.env*`/`db`/`.git`/`.next`) |
| قاعدة مؤقتة معزولة مرآة CI | `DATABASE_URL=file:/tmp/verify_rente.db` — إنشاؤها حرفياً (`SQLite database verify_rente.db created`) |
| الخادم لا يلمس `custom.db` | إثبات `/proc/<pid>/fd`: الخادم pid 22191 يحمل مقبض `verify_rente.db` **وحده** — صفر مقابض لـ `custom.db` |
| `custom.db` سليم | mtime `Dec 26 21:33` قبل وبعد التشغيل كاملاً (614400 بايت ثابت) |
| خادم المعاينة الحي (:3000) سليم | `/api/health` = 200 بعد التنظيف |
| لا أسرار مطبوعة | القيم المقنَّعة `[REDACTED]`؛ مفاتيح المحاكاة وهمية معلنة (`test_dummy_key_123`, `ci-only-*`) |
| تنظيف نهائي | الخادم المؤقت قُتل (0 مستمع على :3100)، `/tmp/verify_rente.db*` و `/tmp/rente-verify` حُذفت |

**مرآة CI الدقيقة** (من `.github/workflows/ci.yml:32-79`): `PAYMENT_GATEWAY_SANDBOX=1`، `CI_RL_BYPASS=1`، `RATE_LIMIT_BYPASS_SECRET=ci-test-bypass-secret`، `NEXTAUTH_SECRET/PAYMENT_HMAC_SECRET=ci-only-*`، `NODE_ENV=production`، `SEED_DEMO=true`، بناء standalone ثم `node server.js` ثم `bun test tests/`. إضافة وحيدة مقصودة: `CHARGILY_API_KEY=test_dummy_key_123` **للمرحلة 3 فقط** (مفتاح وهمي معلن).

---

## 1) حزمة الاختبارات الحية على القاعدة المؤقتة — PASS

| المحاولة | الخادم | النتيجة |
|---|---|---|
| تشغيل أولي | يحمل مفتاح Chargily الوهمي | **29 اختباراً: 16 نجاح / 13 فشل — ملوث بالبيئة** (كل الفشل `502` على `/api/wallet/topup` والمسارات المالية — نفس الآلية الموثقة في `ci.yml:44-48`: وجود المفتاح يجعل `isChargilyConfigured()` صادقاً → فرع البوابة الحقيقي → 502). هذا تشويش بيئي مني، ليس تراجعاً في المنتج |
| **تشغيل نهائي (بيئة CI المطابقة حرفياً، بلا مفتاح، قاعدة مؤقتة طازجة push+seed)** | :3100 بلا مفتاح | **exit=0 — 39 نجاح / 0 فشل / عبر 4 ملفات / 61 استدعاء expect / 12.35 ثانية** |

**الخلاصة**: 39/39 PASS، صفر flaky مرصود في هذا التشغيل، صفر أخطاء verbatim.

---

## 2) فحص PRAGMAs الحي + سلوك المفاتيح الأجنبية — PASS

قيم حية فعلية على اتصال Prisma طازج بـ `/tmp/verify_rente.db` (عبر `$queryRawUnsafe`):

| PRAGMA | القيمة الحية (اتصال طازج) | بعد `hardenSqlite()` التطبيقية (`src/lib/db.ts`) |
|---|---|---|
| `foreign_keys` | **1 (ON)** | 1 (ON) |
| `journal_mode` | **wal** | wal |
| `busy_timeout` | **5000** | 5000 |
| `synchronous` | **2 (FULL)** | 2 (FULL) |

**ملاحظة معمارية**: Prisma 6.19.3 نفسه يفعل `foreign_keys=1` و`busy_timeout=5000` على كل اتصال SQLite — `hardenSqlite()` (WAL + busy_timeout 5000) متطابق مع سلوك المحرك الافتراضي (لا انحراف، درع مزدوج).

**سلوك الحذف الحي مقابل التصريح في المخطط** (صفوف اختبار تُخلَّص بعدها):

| العلاقة | التصريح | السلوك الحي المقاس | الحكم |
|---|---|---|---|
| `Session.user → User` (`schema.prisma` model Session) | `onDelete: Cascade` | حذف المستخدم → الجلسة حُذفت (count=0) | مطابق ✓ |
| `Product.category → Category` (مطلوب، بلا `onDelete` → افتراضي Prisma Restrict) | Restrict ضمنياً | `db.category.delete()` **مرفوض** (Prisma client blocks) | مطابق ✓ |
| نفس الحذف عبر `$queryRawUnsafe` بـ `foreign_keys=ON` | — | **مرفوض على مستوى محرك SQLite** (Code 1811 FOREIGN KEY constraint failed) | طبقة حماية ثانية ✓ |
| `PayoutRequest.vendor → Vendor?` | `onDelete: SetNull` | حذف البائع → الصف **بقي** و`vendorId = null` | مطابق ✓ |

---

## 3) محاكاة Webhook Chargily الموقعة محلياً — PASS على البوابة + **FINDING على الترتيب المعكوس**

تنفيذ `verifySignature` (SDK `@chargily/chargily-pay/lib/utils/index.js`): HMAC-SHA256 hex خام بلا prefix، سرّه `CHARGILY_API_KEY`، مقارنة طول + `timingSafeEqual`، الرمي → 403.

المدخلات: `Payment` (amount=12345, status=pending, `providerPaymentId=ck_wh_*`, purpose=`wallet_topup`) على القاعدة المؤقتة، `CHARGILY_API_KEY=test_dummy_key_123` على الخادم.

| # | السيناريو | HTTP الفعلي | الجسم الفعلي | حالة القاعدة بعده |
|---|---|---|---|---|
| 1 | بلا ترويسة `signature` | **400** | `{"error":"MISSING_SIGNATURE"}` | pending / wallet 0 / tx 0 — لا تغيير ✓ |
| 2 | توقيع خاطئ | **403** | `{"error":"INVALID_SIGNATURE"}` | pending / wallet 0 / tx 0 — لا تغيير ✓ |
| 3 | توقيع صحيح + مبلغ 12346 ≠ 12345 | **400** | `{"error":"AMOUNT_MISMATCH"}` | pending / wallet 0 / tx 0 — الحارس المعمق يشتغل ✓ |
| 4 | توقيع صحيح + مبلغ مطابق (`checkout.paid`) | **200** | `{"received":true}` | status=pending→**completed**، wallet 0→**12345**، txCount=**1** ✓ |
| 5 | إعادة إرسال #4 حرفياً (replay) | **200** | `{"received":true}` | wallet **ما زال 12345** (لا قيد مزدوج)، txCount **ما زال 1**، completed — الاستئثار الذرّي يعمل ✓ |
| 6 | `checkout.failed` موقَّع يصل **بعد** paid | **200** | `{"received":true}` | **Payment.status انقلب completed → `failed`** بينما wallet **ما زال 12345 مقيداً** والقيد الدفتري باقٍ |

### FINDING W-1 (فريد لهذه الجولة — مسار مالي):

`src/app/api/payments/webhook/route.ts:105-108`:
```ts
} else if (
  (checkoutStatus === "failed" || checkoutStatus === "canceled") &&
  payment.status !== "failed"
) {
```
شرط الفرع يفحص `!== "failed"` فقط — لا يحمي `completed`. أي `checkout.failed`/`canceled` متأخر (إعادة تسليم من البوابة، حدث سابق وصل متأخراً، سباق paid/failed) **ينقلب دفعة مكتملة إلى failed** والمال مقيد في المحفظة. النتيجة: مصالحة/تحليلات/مسارات استرداد تقرأ "failed" لأموال أُقيدت فعلاً — انتهاك ثبات "completed نهائي للمال".
**نطاق الأثر**: الفرع نفسه مشترك بين مسار المحفظة ومسار الحجز؛ على مسار الحجز ينتج ثلاثية تناقض (Payment=failed + Booking=confirmed + escrow=held) لأن الفرع لا يلمس الحجز/الضمان. **الإصلاح الدنيا (Phase A-material)**: `payment.status !== "failed" && payment.status !== "completed"` — سطر واحد + حالة اختبار للترتيب المعكوس.

---

## 4) فحص المتصفح الحي / UX / RTL / Console — PASS (Playwright + Chromium متاحان فعلاً)

البيئة: `playwright` (Python venv) + `chromium-1200` — **BROWSER_TOOL_AVAILABLE**. الدخول عبر `/api/auth/login` بحساب البذر `user@standard.dz` → 200 + كوكي `sr_session` محقونة.

### Desktop (1440×900)
- console.error: **0** | pageerror: **0** | شبكة ≥400: **0**
- overflow أفقي: `scrollWidth 1440 = clientWidth 1440` → **false**
- صور مكسورة: **0** (كتالوج = **20/20 صورة سليمة**)
- بيانات حية مصادق عليها معروضة: «رصيد المحفظة 45.250 دج»، «درجة الثقة 72/100»، الدور «زبون»
- **product-dialog: فُتح فعلياً** (`[role=dialog]` موجود) بلا أخطاء داخل الحوار

### Mobile (390×844)
- console.error: **0** | pageerror: **0** | شبكة ≥400: **0**
- overflow أفقي: `390 = 390` → **false**
- صور مكسورة: **0**

### التبويبات المزارة (مجموع المرورين — كل العائلات العشر المطلوبة)
الكتالوج ✓، السلة ✓، الباقات ✓، الخدمات ✓، حجوزاتي ✓، عقودي ✓، العدالة (النزاعات) ✓، الهوية ✓، المحفظة ✓، نبض النظام (system) ✓ + الإضافية: البائعون، الإشعارات، المجلة، لوحة الثقة.
Nav مرصود كاملاً: خروج/الكتالوج/السلة/الباقات/البائعون/حجوزاتي/عقودي/الدليل المحلي/الحرفيون/الخدمات/الخلاصة/العدالة/الهوية/المحفظة/الاشتراكات/الإشعارات/المجلة/نبض النظام.

---

## Bonus — فحص اندماج `dompurify-3.5.1` (Git read-only)

`git merge-tree $(git merge-base main dependabot/npm_and_yarn/dompurify-3.5.1) main dependabot/npm_and_yarn/dompurify-3.5.1` (merge-base = `2dbbda4`):

**النتيجة: الاندماج ليس نظيفاً — تعارضان:**
1. **تعارض محتوى في `package.json`**: فرع dependabot مبني على قاعدة أقدم فيها `date-fns` (غير موجودة في main) ويغيّر سطر dompurify — `<<<<<<< .our "dompurify": "^3.4.17" / ======= "date-fns": "^4.1.0" + "dompurify": "^3.5.1"`
2. **تعارض modify/delete في `package-lock.json`**: الفرع يعدّل ملفاً حذفه main (المشروع على `bun.lock`)

**تضمين عملي**: حتى بعد حل package.json يدوياً إلى `^3.5.1`، `bun install --frozen-lockfile` في CI سيفشل حتى إعادة توليد `bun.lock`، ويُحل package-lock.json بحذفه (الحفاظ على bun.lock مصدر الحقيقة).

---

## الخطوات اليدوية الثلاث (خارج نطاق الـ IDE — أدلة مستودعية مقنَّعة)

| # | الخطوة | دليل من المستودع | ما يتوقعه الـ IDE بعد تنفيذك |
|---|---|---|---|
| 1 | إلغاء Classic PATs (readyrent / Rente␣) | `git remote -v` = `https://[REDACTED]@github.com/Mirxou/ReadyRent_Gala.git` — **توكن مضمّن فعلاً في رابط remote المحلي** | بعد الإلغاء: الـ push/pull من هذا الجهاز سيفشل auth حتى تحديث الـ remote (credential manager أو Fine-grained PAT محصور بالمستودع). لا مفتاح آخر بالكود — صفر `secrets.*` في `.github/workflows/` كلياً |
| 2 | حسم ReadyRent-DB (Supabase/Vercel) | **صفر** إشارات supabase في `src/` `prisma/` `scripts/` `.github/` | الفصل من الكود آمن 100% — القرار الوحيد المتبقي هو تصدير أي بيانات قديمة قبل الحذف (قرارك في الداشبورد) |
| 3 | فصل Netlify (readyrentgala) | لا `netlify.toml`، لا workflow، لا plugin — الإشارات الوحيدة وثائقية (`skills/site-deploy/SKILL.md` + تقارير التدقيق) | إشعارات Deploy Preview الوهمية تتوقف فور قطع GitHub App/Webhook من إعدادات المستودع — لا شيء يُغيَّر في الكود |

---

## الجدول الختامي — PASS / FAIL / UNVERIFIED

| الفحص | الحكم | الملاحظة الحاسمة |
|---|---|---|
| 1. حزمة الاختبارات المعزولة (مرآة CI كاملة) | **PASS** | 39/39، exit=0، 12.35s — التشغيل الأول الملوث مفتاحاً موثق أعلاه وليس تراجع منتج |
| 2. PRAGMAs حية + سلوك Cascade/Restrict/SetNull | **PASS** | القيم: fk=1/wal/5000/sync=2؛ السلوك الثلاثي مطابق للمخطط حرفياً + حماية محرك ثانية |
| 3. Webhook الموقعة (6 سيناريوهات) | **PASS على S1-S5 + FINDING W-1 على S6** | البوابة والتوقيع والidempotency سليمة؛ الترتيب المعكوس يقلب completed→failed والمال مقيد (`route.ts:105-108`) |
| 4. المتصفح Desktop+Mobile (console/شبكة/RTL/overflow/صور/حوار المنتج) | **PASS** | صفر أخطاء، صفر overflow، 20/20 صورة، product-dialog يفتح، كل التبويبات تعمل |
| Bonus. اندماج dompurify-3.5.1 | **CONFLICT (ليس نظيفاً)** | تعارض package.json + modify/delete على package-lock.json؛ يتطلب حل يدوي + تجديد bun.lock |
| عزل `custom.db` والخادم الحي | **PASS** | fd-proof + mtime + :3000 سليم 200 |
| الخطوات اليدوية 1-3 | **USER-SIDE** | خارج نطاق الـ IDE — الأدلة المقنَّعة أعلاه؛ لا شيء في الكود يعيقها |

**الخلاصة للانتقال إلى Phase A**: كل البنية التحتية للتحقق (CI-mirror، العزل، الاختبارات، البوابة، الواجهة) خضراء؛ الفجوة الوحيدة المرصودة حيةً هي **W-1** (فرع failed بلا حارس completed) — مرشح طبيعي ليكون أول بند في Phase A (مال، سطر واحد + اختبار)، مع حل فرع dompurify يدوياً قبل أي merge.
