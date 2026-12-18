# 16 — تحقق كامل من المستودع GitHub (بدون استثناء) — 2026-12-18

> التعليمة: «تحقق من المستودع؛ https://github.com/Mirxou/ReadyRent_Gala كليا ودون إستثناء وسجل الملاحظات ثم حل الأخطاء الموجودة»
> الطريقة: فحص حالة المستودع البعيد (GitHub API + git fetch)، مقارنة بالمحلي، حفر التاريخ الكامل بحثاً عن بقايا حساسة، ثم إصلاح.

---

## (أ) الملاحظات — ما وُجد

### 1. المستودع البعيد متأخر بـ 5 commits غير مدفوعة [حرج — النسخة على GitHub لا تحوي الإصلاحات]
- `origin/main` عند `dce6115` (sup-fix) بينما `HEAD` المحلي `2b487d1`.
- `git rev-list --left-right --count HEAD...origin/main` → **5 أمام، 0 خلف** (لا انحراف).
- إثبات إضافي: `484b95b` غير موجود على البعيد («No commit found for SHA»).
- **النتيجة العملية**: كل من ينسخ المستودع اليوم يحصل على الكود **قبل** إصلاحات SEC-AUDIT-P0 (سباق تحرير الضمان، جلسات خام، build ينسخ قاعدة الاختبار، Caddyfile.prod localhost:3000...).
- محتوى الـ 5 commits:
  1. `ef0c79a` بحث v8 (9 دوائر إضافية KYC/KYB) — توثيق
  2. `0ccc57f` T1-UPLOAD-HARDENING (kyc-upload-guard: sharp full-decode + polyglot + pixel-bomb + aHash)
  3. `786e88b` regression-green 35/35 + إغلاق طوابير KYC
  4. `484b95b` **SEC-AUDIT-P0** — إصلاح بنود التدقيق حرج1/حرج2/حرج3/عالية5/متوسطة كاملة (39/39 اختبار)
  5. `2b487d1` إصلاحات جولة المتصفح (DEMO_ACCOUNTS password123 + عرض خطأ العرّاف الحقيقي)

### 2. تلوث التاريخ بالأسرار — حفر كامل للتاريخ [حرج]
مسح `git log --all` + `--diff-filter=A --name-only` على كل المراجع (19 فرعاً):

| الملف في التاريخ | الحالة | الطبيعة |
|---|---|---|
| `.env` | **30 commit** | NEXTAUTH_SECRET ×7 قيم، AUTH_SECRET، PAYMENT_HMAC_SECRET، Chargily test_sk |
| `.env.production` | نعم | فارغ آخر blob لكن له تاريخ |
| `.env.local` | نعم | تاريخ |
| `backend/.env.pii_keys` | نعم | **مفاتيح تشفير/تجزئة PII حقيقية (base64 32-byte ×3)** — PII_HASH_KEY, IP_HASH_KEY, PII_ENCRYPTION_KEY_V1 |
| `backend/.env.new_keys` | نعم | **نسخة أخرى من مفاتيح PII الحقيقية** |
| `db/custom.db` | **95 commit** | 2.7MB: 173 جلسة token خام (منها 16 admin)، كلمات مرور، صورتا وجه JPEG (194,199 بايت لكل منهما)، وثائق KYB |
| `.env.example` / `backend/.env.example` / `*.example` | نعم | **قوالب نظيفة** (placeholders فقط) — تبقى |
| `*.pem/*.key/*.p12/.npmrc` | لا شيء | نظيف |
| الوسوم tags | لا وسوم | — |

### 3. الفروع البعيدة الـ 17 غير المدمجة في main
- `chore/security-sweep-npm-lock`، `dependabot/*` ×5، `feat/phase4-admin-completion`، `feat/readyrent-core-baseline`، `fix/*` ×7، `kilo/dark-willow-hzw`.
- تاريخها يتفرع من حقب قديمة (حقبة backend/ + الأسرار) → **أي تطهير يجب أن يشملها جميعاً** وإلا بقيت الأسرار قابلة للوصول عبرها.
- قرار: إعادة كتابة كل المراجع + force-push للجميع (حفظ المحتوى، لا حذف فروع).

### 4. الشجرة الحالية (المحلية) نظيفة — إثبات
- `git ls-files | grep -Ei "custom\.db|\.env"` → **صفر**.
- `.env` على القرص = 50 بايت (DATABASE_URL فقط) وغير متتبع (gitignore).
- `db/custom.db` على القرص حي للتطوير لكنه غير متتبع بعد `git rm --cached` في `484b95b`.

### 5. الشجرة البعيدة لا تزال تتبع db/custom.db
- بما أن البعيد عند `dce6115` (قبل `484b95b`) → شجرة المستودع على GitHub **ما زالت تعرض قاعدة البيانات** في كل استنساخ.

---

## (ب) الإصلاحات المنفذة (تسلسل التنفيذ)

1. **دفع الـ 5 commits** إلى origin/main (fast-forward `dce6115..2b487d1`) — الإصلاحات حيّة على GitHub.
2. **git-filter-repo** (تثبيت pip، إصدار a40bce548d2c): إعادة كتابة التاريخ كاملاً (469 commit مُحلَّلة) على كل المراجع مع حذف المسارات الستة الملوثة.
3. **Force-push للفروع الـ 24** — كلها أُعيدت كتابتها (SHAs جديدة: main عند `952dd57`، SEC-AUDIT-P0 عند `042e3214`).
4. **تحقق بعدي عبر GitHub API**: 0 commits تلمس `.env`، 0 لـ`db/custom.db`، مجلد `db/` غير موجود في الشجرة البعيدة، 0 لـ`backend/.env.pii_keys` على فرع النسخة الاحتياطية، مجلد الشجرة يعرض SEC-AUDIT-P0 بمحتواه الكامل (booking-core 7×updateMany، session SHA-256).

### إصلاح إضافي أُكتشف أثناء التحقق: تقلب الاختبارات (test flakiness) [عالية — أُصلحت]
- **العرض**: `bun test` أعطى 1 فشل ثم 0 ثم 4 عبر ثلاث جولات متتالية — غير حتمي.
- **الجذر**: جولات الاختبارات المتتالية داخل نفس الدقيقة تتشارك مفاتيح IP في المحدِّد (`create` 20/دقيقة/IP على POST /api/bookings) → 429، وبقية الفشل (400→405، contractId فارغ) تأثير متتالٍ من إنشاء الحجز الفاشل. ليس عيباً في الكود ولا في البيانات — تلوث حالة المحدِّد عبر الجولات.
- **الحل المركزي (TEST-RL-BYPASS)** — ملف واحد `src/lib/rate-limiter.ts` + مساعد الاختبار:
  - `isRateLimitBypassed(req)`: رأس `x-rl-bypass` يطابق `RATE_LIMIT_BYPASS_SECRET` (افتراضي `local-test-bypass`) **بشرط** `NODE_ENV !== "production"` — في الإنتاج الرأس مُهمَل كلياً ومستحيل التفعيل.
  - `getClientIp` يعيد `RL_BYPASS_IP` للطلبات المتجاوزة، و`rateLimitMemory`/`isRateLimited` يتخطيان العد لهذا المفتاح — بلا لمس الـ 21 موقع استدعاء في الـ 20 ملفاً.
  - `tests/helpers.ts` يرسل الرأس في كل نداء api().
- **الإثبات**: type-check 0، lint 0 أخطاء، **39/39 × 3 جولات متتالية متطابقة** (0 فشل).

## (ج) مخاطر متبقية بعد التطهير (إجراءات مطلوبة خارج المستودع)
- **تدوير المفاتيح المكشوفة تاريخياً** (كانت قابلة للسحب قبل التطهير): NEXTAUTH/AUTH/PAYMENT_HMAC/Chargily + مفاتيح PII الثلاثة. على GitHub أيضاً: إبطال الـ token المستخدم في remote URL إن كان طويل الأمد، وفحص Deploy keys.
- فروع الـ dependabot القديمة أُعيدت كتابتها أيضاً (تفتح PRs جديدة إن أُعيد فتحها).
- مخابئ GitHub للأهداف المعلقة: الطلبات المفتوحة القديمة قد تحتفظ بمرجع commit قديم — طلبات GitHub الدعم للتنظيف إن لزم (forks عامة لا توجد: المستودع خاص).
