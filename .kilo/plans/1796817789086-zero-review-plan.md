# STANDARD.Rent — Zero-Review Plan (مراجعة صفرية شاملة)

> **الهدف:** مراجعة شاملة وعميقة للكود، البنية، الأمان، الأداء، وقابلية الصيانة قبل الانتقال للإنتاج.
> **النطاق:** جميع الجوانب التقنية — من قاعدة البيانات للواجهة، من الـ CI/CD للتوثيق.

---

## 📋 ملخص المشروع

| البعد | الوضع الحالي |
|-------|---------------|
| **إطار العمل** | Next.js 16.5.1 (App Router) + React 19.2.3 + Turbopack |
| **قاعدة البيانات** | PostgreSQL + Prisma ORM (34 نموذج) |
| **النمط المعماري** | Server Components افتراضيًا، Client Components عند الحاجة |
| **المصادقة** | جلسات موقعة HMAC-SHA256 + تخزين في DB (Model `Session`) |
| **الدفع** | Chargily Pay (Algeria) — بوابة فقط، لا refund/payout API |
| **الملفات** | Cloudinary (تخزين + تحسين صور) |
| **البريد** | Resend (قوالب عربية RTL) |
| **المراقبة** | Sentry (server + client) + Audit Log في DB |
| **PWA** | Serwist (Service Worker + precaching + API caching) |
| **Docker** | Multi-stage build (standalone output) |
| **CI/CD** | GitHub Actions (lint + type-check + build + db:generate) |

---

## 🎯 مراحل المراجعة

### المرحلة 1: الأمان (Security Audit) — **أولوية قصوى**

| # | مجال الفحص | التفاصيل | حالة معروفة |
|---|------------|-----------|-------------|
| 1.1 | **إدارة الأسرار** | التحقق من عدم وجود مفاتيح في الكود، استخدام `process.env` فقط، وجود `.env.example` كامل | ✅ `.env.example` موجود، لا أسرار في الكود |
| 1.2 | **توقيع الجلسات** | HMAC-SHA256 مع سر متغير، تحقق timing-safe، انتهاء صلاحية 7 أيام، تنظيف منتهي الصلاحية | ✅ مطبق في `auth-server.ts` |
| 1.3 | **حماية CSRF** | لا يوجد middleware — التحقق من أن الـ cookies آمنة (`__Host-` في prod، `HttpOnly`, `SameSite=lax`) | ⚠️ لا يوجد CSRF token صريح، الاعتماد على SameSite |
| 1.4 | **Rate Limiting** | In-memory Map — لا يعمل في بيئة multi-instance (Kubernetes, متعددة الحاويات) | ⚠️ **مشكلة معروفة** — يحتاج Redis في الإنتاج |
| 1.5 | **التحقق من مدخلات API** | Zod schemas في `lib/validators.ts` — مطبق على جميع المسارات الحرجة | ✅ مطبق بشكل جيد |
| 1.6 | **حجم الطلب (DoS)** | `readValidatedBody` مع حد 100KB + streaming read — يمنع استهلاك الذاكرة | ✅ مطبق في `rate-limiter.ts` |
| 1.7 | **SQL Injection** | Prisma ORM فقط — لا توجد استعلامات خام | ✅ آمن |
| 1.8 | **XSS / CSP** | CSP صارم في `next.config.ts` — `unsafe-inline` للـ styles فقط، لا `unsafe-eval` في prod | ✅ مطبق |
| 1.9 | **Webhook Verification** | Chargily signature verification عبر HMAC — قراءة raw body أولاً | ✅ مطبق في `webhook/route.ts` |
| 1.10 | **IDOR / Authorization** | التحقق من ملكية الموارد في كل API (booking, contract, dispute, wallet) | ⚠️ يحتاج تدقيق شامل لكل endpoint |
| 1.11 | **Password Policy** | bcrypt cost=12، حد أدنى 8 أحرف، قفل بعد 10 محاولات فاشلة (30 دقيقة) | ✅ مطبق |
| 1.12 | **2FA** | حقول في Schema (`is2FaEnabled`, `twoFaSecret`) لكن **لا يوجد أي تنفيذ** | ❌ **فجوة** — إما حذف الحقول أو التنفيذ |
| 1.13 | **File Upload** | التحقق من النوع (jpg/png/webp/gif) والحجم (5MB) عبر Cloudinary | ✅ مطبق في `lib/upload.ts` |
| 1.14 | **Email Security** | Resend مع قوالب ثابتة — لا user input في HTML مباشرة | ✅ آمن |
| 1.15 | **Audit Logging** | `ActivityLog` model + `auditLog()` في `lib/logger.ts` — يكتب للـ DB | ✅ موجود |

**المهام الحرجة للمرحلة 1:**
- [ ] استبدال In-Memory Rate Limiter بـ Redis (Upstash أو self-hosted) للإنتاج
- [ ] تدقيق شامل لـ IDOR على جميع API routes (خاصة `/api/bookings/[id]`, `/api/contracts/[id]`, `/api/wallet/*`)
- [ ] اتخاذ قرار نهائي بخصوص 2FA: تنفيذ أو حذف الحقول من Schema
- [ ] إضافة CSRF protection للـ forms الحساسة (تغيير كلمة المرور، إعدادات الحساب)

---

### المرحلة 2: قاعدة البيانات والنماذج (Database & Schema Review)

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 2.1 | **تسمية الحقول** | استخدام `@map` لـ snake_case في DB، camelCase في الكود — متسق |
| 2.2 | **الفهارس (Indexes)** | فهارس على الحقول المستعلَمة بكثرة (userId, status, categoryId, etc.) — موجود |
| 2.3 | **القيود (Constraints)** | Unique constraints على email, username, slug, session token — موجود |
| 2.4 | **العلاقات (Relations)** | Cascade delete على العلاقات الحساسة (CartItem, Wishlist, Session) — صحيح |
| 2.5 | **الحقول غير المستخدمة** | `User.is2FaEnabled`, `User.twoFaSecret`, `Address.deliveryZoneId` — **مرشحة للحذف** |
| 2.6 | **نموذج Booking** | **مفقود حقل `depositAmount`** — موجود في Product لكن ليس في Booking (Bug معروف) |
| 2.7 | **نموذج Payment** | `escrowStatus` موجود لكن لا يوجد حقل `depositHeld` منفصل — الاعتماد على Product.depositAmount |
| 2.8 | **Soft Deletes** | لا يوجد `deletedAt` — الحذف فعلي (Cascade) — قرار معماري مقصود؟ |
| 2.9 | **Migration History** | Migration واحدة (`0_init`) — 562 سطر — لا يوجد تاريخ تدريجي |
| 2.10 | **Seed Data** | `prisma/seed.ts` موجود — يحتاج تحقق من البيانات الأساسية (plans, categories, insurance) |

**المهام للمرحلة 2:**
- [ ] إضافة حقل `depositAmount` (أو `depositHeld`, `depositReturned`, `lateFeePerDay`, `lateFee`, `overdueAt`) لنموذج `Booking` — **حرج**
- [ ] حذف الحقول غير المستخدمة: `is2FaEnabled`, `twoFaSecret`, `deliveryZoneId` — أو تنفيذ 2FA
- [ ] مراجعة الحاجة لـ Soft Deletes على النماذج الحساسة (User, Booking, Payment)
- [ ] تقسيم Migration الأولية إلى migrations تدريجية لتاريخ أفضل
- [ ] إضافة فهارس مركبة للاستعلامات الشائعة (مثلاً: `userId + status` على Booking)

---

### المرحلة 3: API Design & Implementation

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 3.1 | **REST Consistency** | استخدام الأفعال HTTP الصحيحة (GET, POST, PATCH, DELETE) — مطبق بشكل جيد |
| 3.2 | **Response Format** | تنسيق موحد: `{ success, dignity_preserved, data?, message_ar, message_en, code }` — ممتاز |
| 3.3 | **Error Handling** | Try-catch في كل route، logging مركزي، لا تسريب stack traces — جيد |
| 3.4 | **Validation** | Zod schemas مشتركة في `lib/validators.ts` — DRY ممتاز |
| 3.5 | **Authentication** | `getSessionFromRequest` في كل route محمي — متسق |
| 3.6 | **Authorization** | دور المستخدم (`role`) يستخدم للتحكم — لكن لا يوجد middleware مركزي |
| 3.7 | **Pagination** | `page`, `limit` مع validation و NaN guard — مطبق في Products API |
| 3.8 | **Filtering/Search** | query parameters منظمة — موجود في Products، يحتاج توحيد في باقي APIs |
| 3.9 | **Webhooks** | Chargily webhook مع signature verification — صحيح |
| 3.10 | **Idempotency** | لا يوجد idempotency keys للعمليات الحرجة (دفع، إلغاء، استرداد) — **فجوة** |
| 3.11 | **API Versioning** | لا يوجد versioning في المسارات — مقبول للمرحلة الحالية |
| 3.12 | **Documentation** | لا يوجد OpenAPI/Swagger — توثيق في الكود فقط |

**المهام للمرحلة 3:**
- [ ] إضافة Idempotency Keys للعمليات المالية الحرجة (checkout, release-escrow, refund-escrow, payout)
- [ ] توحيد نمط الفلترة والبحث عبر جميع APIs
- [ ] إضافة OpenAPI spec (يمكن توليدها من Zod schemas)
- [ ] مراجعة جميع endpoints للتحقق من Authorization دقيق (خاصة admin vs vendor vs customer)

---

### المرحلة 4: المالية والإسكرو (Financial & Escrow System) — **قلب النظام**

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 4.1 | **Deposit Calculation** | `computeDepositHeld` في `lib/escrow.ts` — قاعدة موحدة: explicit product deposit أو 30% من الإيجار | ✅ صحيح |
| 4.2 | **Late Fee Logic** | 30% من السعر اليومي، مقيد بالوديعة المحتجزة، يتجمد عند أول تأخير — صحيح | ✅ صحيح |
| 4.3 | **Escrow States** | `none` → `held` → `released`/`refunded` — الانتقالات محمية | ⚠️ يحتاج تدقيق انتقالات الحالة |
| 4.4 | **Atomic Transactions** | استخدام `db.$transaction` في `ensureContractForBooking` و `release-escrow` — جيد | ✅ موجود في الأماكن الحرجة |
| 4.5 | **Money Precision** | جميع المبالغ بالسنتيات (Integer DZD) — لا float — ممتاز | ✅ صحيح |
| 4.6 | **Platform Revenue** | نموذج `PlatformRevenue` يسجل كل عمولة/اشتراك/تأمين — مصدر حقيقة واحد | ✅ ممتاز |
| 4.7 | **Payout Model** | `PayoutRequest` (طلب السحب) + `PayoutRecord` (سجل الدفع) + نقل يدوي — واقعي للجزائر | ✅ صحيح |
| 4.8 | **Refund Model** | `RefundRecord` مع deadline 15 يوم (قانون 18-05) — ملتزم قانونياً | ✅ صحيح |
| 4.9 | **Wallet** | `walletBalance` على User + `Transaction` log — بسيط وفعال | ✅ صحيح |
| 4.10 | **Insurance** | نموذج `InsurancePlan` + شراء عبر API — موجود لكن يحتاج تدقيق التكامل | ⚠️ يحتاج تحقق |
| 4.11 | **Double-entry** | لا يوجد double-entry bookkeeping رسمي — الاعتماد على Transaction log | ⚠️ **مخاطرة** للتدقيق المالي |

**المهام الحرجة للمرحلة 4:**
- [ ] تدقيق شامل لانتقالات حالة الـ Escrow (state machine) — منع انتقالات غير صالحة
- [ ] إضافة double-entry ledger أو على الأقل reconciliation job دوري
- [ ] اختبار سيناريوهات الحافة: إلغاء أثناء overdue، استرداد جزئي، نزاع أثناء escrow held
- [ ] التحقق من أن `depositAmount` في Product يستخدم بشكل صحيح في كل مكان (booking create, webhook, contract)

---

### المرحلة 5: العقود والتوثيق (Contracts & Verification/KYC)

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 5.1 | **Contract Generation** | `generateContractTerms` (9 أقسام عربية) + `computeContractHash` (SHA-256 deterministic) | ✅ موجود |
| 5.2 | **Contract Hash Verification** | **مفقود** في `/api/contracts/[id]/sign` — يجب إعادة حساب الهاش قبل التوقيع | ❌ **Bug حرج معروف** |
| 5.3 | **Contract Lifecycle** | `draft` → `signed` → `finalized` → `expired` — لكن لا تحديث عند الإلغاء | ❌ **Bug معروف** |
| 5.4 | **Digital Signature** | تخزين `renterSignature` كقيمة — لا تحقق تشفيري — مقبول لـ MVP | ⚠️ ملاحظة |
| 5.5 | **KYC/Verification** | نموذج `IdentityVerification` + `VerificationVote` (5 أصوات مجتمع) — **صفحة جاهزة، لا APIs** | ❌ **فجوة كبيرة** |
| 5.6 | **Face Photo Storage** | Base64 في DB (يمكن 5MB) — غير مستدام للإنتاج | ⚠️ يحتاج S3/Cloudinary |
| 5.7 | **Contract Snapshot** | JSON snapshot في العقد — يحتوي `deposit_amount` في webhook لكن ليس في generate route | ❌ **تناقض معروف** |

**المهام الحرجة للمرحلة 5:**
- [ ] تنفيذ APIs التحقق: `submit`, `status`, `pending`, `vote` — **أولوية عالية** (الصفحة جاهزة)
- [ ] إصلاح التحقق من `contractHash` عند التوقيع
- [ ] تحديث حالة العقد عند الإلغاء (`expired`)
- [ ] نقل `facePhoto` لتخزين كائنات (Cloudinary/S3) وليس Base64 في DB
- [ ] توحيد snapshot بين webhook و generate route

---

### المرحلة 6: الواجهة الأمامية (Frontend & UX)

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 6.1 | **Server Components** | الصفحة الرئيسية (`app/page.tsx`) محولة لـ Server Component — SEO ممتاز | ✅ |
| 6.2 | **Client Components** | استخدام `"use client"` فقط عند الحاجة (interactivity, hooks) — منضبط | ✅ |
| 6.3 | **State Management** | Zustand للمحلي، TanStack Query للسيرفر — فصل صحيح | ✅ |
| 6.4 | **Forms** | React Hook Form + Zod validation — متسق مع API | ✅ |
| 6.5 | **UI Library** | Radix UI + Tailwind + shadcn patterns — مكونات قابلة لإعادة الاستخدام | ✅ |
| 6.6 | **i18n** | `language-switcher` موجود لكن **لا ملفات ترجمة** — العربية فقط حالياً | ❌ **فجوة** |
| 6.7 | **Accessibility** | Radix primitives توفر a11y أساساً — يحتاج تدقيق شامل | ⚠️ |
| 6.8 | **Performance** | Next.js Image + Cloudinary optimization، code splitting تلقائي | ✅ |
| 6.9 | **Error Boundaries** | `error.tsx` + `client-error-boundary.tsx` — موجود | ✅ |
| 6.10 | **Loading States** | Skeletons في المكونات — موجود | ✅ |
| 6.11 | **PWA** | Service Worker + Manifest + Icons — كامل | ✅ |
| 6.12 | **Responsive** | Tailwind responsive utilities — يحتاج اختبار على أحجام شاشات مختلفة | ⚠️ |

**المهام للمرحلة 6:**
- [ ] تنفيذ نظام i18n بسيط (ملفات JSON للعربية/الفرنسية/الإنجليزية)
- [ ] تدقيق إمكانية الوصول (a11y) — focus management, ARIA labels, color contrast
- [ ] تحسين Core Web Vitals (LCP, CLS, INP) — قياس وإصلاح
- [ ] اختبار الاستجابة على mobile/tablet/desktop

---

### المرحلة 7: الاختبارات والجودة (Testing & Quality)

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 7.1 | **E2E Tests** | Playwright — 9 critical paths فقط (صفحات عامة) — **تغطية قليلة جداً** | ❌ |
| 7.2 | **Unit Tests** | Jest + Testing Library — ملف واحد فقط (`product-card.test.tsx`) | ❌ |
| 7.3 | **Type Safety** | `typescript: { ignoreBuildErrors: false }` — صارم، 0 أخطاء | ✅ |
| 7.4 | **Linting** | ESLint (Next.js config) — 0 أخطاء، 25 تحذير (معظمها عمدية) | ✅ |
| 7.5 | **Contract Tests** | لا يوجد — APIs غير مختبرة بعقود | ❌ |
| 7.6 | **Visual Regression** | لا يوجد | ❌ |
| 7.7 | **Load Testing** | لا يوجد | ❌ |

**المهام للمرحلة 7:**
- [ ] إضافة E2E tests للمسارات الحرجة: تسجيل دخول → حجز → دفع → عقد → إرجاع
- [ ] إضافة Unit tests للوظائف الحساسة: `lib/escrow.ts`, `lib/auth-server.ts`, `lib/validators.ts`
- [ ] إعداد Contract Testing للـ APIs (Pact أو مشابه)
- [ ] إضافة Visual Regression Tests للـ UI components
- [ ] Load testing للـ checkout و webhook endpoints

---

### المرحلة 8: البنية التحتية والتشغيل (Infrastructure & Operations)

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 8.1 | **Docker** | Multi-stage build، standalone output، `.dockerignore` — جاهز للإنتاج | ✅ |
| 8.2 | **Docker Compose** | `docker-compose.yml` (dev) + `docker-compose.prod.yml` — يشمل notifications service | ✅ |
| 8.3 | **Environment Config** | `.env.example` كامل (8 متغيرات) مع تعليقات ثنائية اللغة | ✅ |
| 8.4 | **Health Checks** | `/api/health` موجود — يحتاج تحقق من محتوى الاستجابة | ⚠️ |
| 8.5 | **Logging** | `lib/logger.ts` مع مستويات + audit log للـ DB — جيد | ✅ |
| 8.6 | **Monitoring** | Sentry (server + client) — DSN مطلوب للإنتاج | ⚠️ |
| 8.7 | **CI/CD** | GitHub Actions: lint + type-check + build + db:generate — على كل push/PR | ✅ |
| 8.8 | **Database Migrations** | Prisma Migrate — migration واحدة أولية، يحتاج تاريخ تدريجي | ⚠️ |
| 8.9 | **Backup Strategy** | غير موثق — يحتاج خطة نسخ احتياطي لـ PostgreSQL | ❌ |
| 8.10 | **Disaster Recovery** | غير موثق | ❌ |
| 8.11 | **Secrets Management** | متغيرات بيئة فقط — للإنتاج يحتاج Vault/Sealed Secrets | ⚠️ |
| 8.12 | **Caddy** | `Caddyfile` + `Caddyfile.prod` — Reverse proxy مع HTTPS تلقائي | ✅ |

**المهام للمرحلة 8:**
- [ ] توثيق خطة النسخ الاحتياطي والاستعادة (RPO/RTO)
- [ ] إضافة health check شامل (DB connectivity, external APIs)
- [ ] إعداد Secrets Management للإنتاج (1Password, Vault, أو GitHub Environments)
- [ ] تقسيم Migration الأولية إلى migrations تدريجية
- [ ] إضافة runbook للعمليات الحرجة (إعادة تشغيل، rollback، incident response)

---

### المرحلة 9: الديون التقنية والتنظيف (Technical Debt & Cleanup)

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 9.1 | **Dead API Client** | مجلد `lib/api/` به 16 ملف، 4 فقط مستخدمة، 231 طريقة منها 61% ميتة | ❌ **موثق في MASTERPLAN** |
| 9.2 | **Unused Components** | 33+ مكون غير مستخدم موثق في MASTERPLAN | ❌ **موثق** |
| 9.3 | **Duplicate Files** | `src/app/`, `public/public/`, `app/contracts/_id_/page.tsx` | ❌ **موثق** |
| 9.4 | **Large Files Refactored** | 6 ملفات كبيرة مفككة لـ `_components/` — تم في PR #19 | ✅ **منجز** |
| 9.5 | **Orphan Models** | `DeliveryZone`, `Branch`, `ChatSession`, `CMSPage`, `BlogPost`, `LocalGuideService` — نماذج بلا APIs | ⚠️ |
| 9.6 | **Inconsistent API Paths** | بعض المسارات تستخدم `/api/x/x/` (مزدوج) — تم إصلاح معظمها | ⚠️ متبقي |
| 9.7 | **TODO/FIXME Comments** | يحتاج بحث شامل | ❓ |

**المهام للمرحلة 9:**
- [ ] حذف مجلد `lib/api/` بالكامل ودمج الـ 4 المفيدة في `lib/api.ts` — **أولوية عالية**
- [ ] حذف 33+ مكون غير مستخدم — **أولوية عالية**
- [ ] حذف الملفات المكررة — **أولوية عالية**
- [ ] اتخاذ قرار بخصوص النماذج اليتيمة: بناء APIs أو حذف النماذج
- [ ] تنظيف `lib/api.ts` من الطرق الميتة (~142 طريقة)

---

### المرحلة 10: التوثيق ونقل المعرفة (Documentation & Knowledge Transfer)

| # | مجال الفحص | التفاصيل |
|---|------------|-----------|
| 10.1 | **README** | غير موجود في الجذر — فقط `AGENTS.md` و `CLAUDE.md` | ❌ |
| 10.2 | **API Docs** | لا يوجد — فقط تعليقات في الكود | ❌ |
| 10.3 | **Architecture Docs** | `MASTERPLAN.md`, `PORTING-MAP.md`, `PRODUCTION-MIGRATION.md` — ممتازة للقرارات | ✅ |
| 10.4 | **Database Docs** | التعليقات في `schema.prisma` — جيدة | ✅ |
| 10.5 | **Deployment Guide** | في `PRODUCTION-MIGRATION.md` — جزئي | ⚠️ |
| 10.6 | **Runbooks** | غير موجودة | ❌ |
| 10.7 | **ADR (Architecture Decision Records)** | موثقة ضمن `MASTERPLAN.md` و `PORTING-MAP.md` — جيد | ✅ |
| 10.8 | **Changelog** | غير موجود — `worklog.md` موجود لكن داخلي | ❌ |

**المهام للمرحلة 10:**
- [ ] إنشاء `README.md` شامل (تشغيل محلي، نشر، بنية، مساهمة)
- [ ] توليد API Documentation من Zod schemas (OpenAPI)
- [ ] توثيق Runbooks للعمليات الحرجة
- [ ] إضافة CHANGELOG.md عام

---

## 📊 مصفوفة الأولويات (Priority Matrix)

| الأولوية | العناصر | عدد |
|-----------|----------|-----|
| **P0 — حرجة (تمنع الإنتاج)** | Rate Limiter → Redis، IDOR audit، Deposit field في Booking، Contract hash verification، KYC APIs، Idempotency keys | 6 |
| **P1 — عالية (مخاطر كبيرة)** | 2FA decision، Double-entry ledger، Face photo storage، i18n، E2E tests، Backup/DR plan | 6 |
| **P2 — متوسطة (جودة/صيانة)** | Dead code cleanup، Orphan models، API versioning، OpenAPI docs، a11y audit، Load testing | 6 |
| **P3 — منخفضة (تحسينات)** | Soft deletes، Migration history، Visual regression، CHANGELOG، README | 5 |

---

## 🚀 خطة التنفيذ المقترحة (Phased Approach)

### **السبرينت 1 (أسبوع 1-2): الأسس الحرجة — P0 فقط**
1. استبدال In-Memory Rate Limiter بـ Redis (Upstash recommended)
2. إضافة حقل `depositHeld` + حقول late fee لنموذج `Booking` + Migration
3. إصلاح `contractHash` verification في sign endpoint
4. تحديث حالة العقد عند الإلغاء
5. تنفيذ KYC APIs (4 endpoints) — الصفحة جاهزة
6. إضافة Idempotency keys للعمليات المالية
7. تدقيق IDOR على جميع endpoints الحساسة

### **السبرينت 2 (أسبوع 3-4): الاستقرار والجودة — P1**
1. قرار 2FA: تنفيذ أو حذف الحقول
2. نقل face photo لـ Cloudinary/S3
3. إضافة double-entry reconciliation job
4. تنفيذ i18n (ar/fr/en)
5. إضافة E2E tests للمسار الكامل (auth → booking → payment → contract)
6. توثيق خطة Backup/DR

### **السبرينت 3 (أسبوع 5-6): التنظيف والتوثيق — P2 + P3**
1. حذف dead code (lib/api/, unused components, duplicate files)
2. تنظيف lib/api.ts
3. قرار النماذج اليتيمة
4. توليد OpenAPI docs
5. a11y audit + إصلاحات
6. README + CHANGELOAD + Runbooks

### **السبرينت 4 (أسبوع 7): التحقق والإنتاج**
1. Load testing
2. Security penetration test (اختراق تجريبي)
3. Staging deployment + full regression
4. Production deployment checklist
5. Go-live

---

## ✅ معايير القبول للمراجعة الصفرية (Definition of Done)

| المعيار | كيفية التحقق |
|----------|---------------|
| **أمان** | لا ثغرات P0/P1 في Penetration Test، جميع أسرار في Vault، Rate Limiting موزع |
| **مالية** | جميع انتقالات escrow مختبرة، double-entry reconciliation يمر، لا تسريب فلوس |
| **عقود** | Hash verification يعمل، KYC APIs مكتملة ومختبرة، face photo في Cloudinary |
| **API** | جميع endpoints محمية بـ authz صحيح، Idempotency على العمليات الحرجة، OpenAPI مولد |
| **اختبارات** | E2E coverage > 80% للمسارات الحرجة، Unit coverage > 70% للوظائف المالية |
| **أداء** | LCP < 2.5s، CLS < 0.1، INP < 200ms على الصفحة الرئيسية والمنتجات |
| **إنتاج** | Docker image < 500MB، Health check يمر، Rollback < 5 دقائق، Backup يومي مؤكد |
| **توثيق** | README كامل، API docs محدثة، Runbooks للعمليات الحرجة |

---

## 📝 ملاحظات ختامية

هذا المشروع **ناضج تقنياً** مع قرارات معمارية سليمة:
- ✅ فصل صحيح بين Server/Client Components
- ✅ Escrow system مصمم بعناية مع Gelding من codebase آخر
- ✅ تنسيق استجابة API موحد وممتاز
- ✅ Prisma schema شامل مع فهارس صحيحة
- ✅ CI/CD جاهز، Docker جاهز، PWA كامل

**أكبر المخاطر للإنتاج:**
1. **In-Memory Rate Limiter** — لن يعمل في multi-instance
2. **Missing KYC APIs** — صفحة كاملة بلا backend
3. **Contract Hash Verification** — ثغرة أمنية في التوقيع
4. **No Idempotency** — خطر تكرار عمليات مالية
5. **Incomplete Testing** — لا ثقة في عدم الانحدار

**التوصية:** التركيز على **السبرينت 1** أولاً — هذه الـ 6 عناصر P0 هي الفاصل بين "يعمل في التطوير" و"آمن للإنتاج".

---

*خطة المراجعة الصفرية — STANDARD.Rent — تم إنشاؤها بتاريخ 2026-12-09*