# STANDARD.Rent — تحليل الميزات المبنية وغير المستعملة/غير الموصولة

> **الخلاصة:** معظم "الفجوات" الموثقة في MASTERPLAN **تم تنفيذها بالفعل** في الأشهر الأخيرة. الكودباز أكثر نضجاً مما توحي به الوثائق القديمة.

---

## ✅ الميزات المُنفذة بالكامل (تعمل End-to-End)

| الميزة | APIs | Frontend | قاعدة البيانات | ملاحظات |
|----------|------|----------|---------------|---------|
| **التحقق من الهوية (KYC/Verification)** | 4 APIs (`submit`, `status`, `pending`, `vote`) | صفحة كاملة 1533 سطر + `useVerification` hook | `IdentityVerification` + `VerificationVote` | يعمل بالكامل — مراجعة مجتمعية 5 أصوات |
| **حجز الباقات (Bundle Booking)** | 4 APIs (`bundles`, `[id]`, `calculate-price`, `book`) | صفحات `/bundles` و `/bundles/[id]` | `Bundle` + `BundleItem` | ينشئ Booking لكل منتج في الباقة |
| **لوحة تحكم البائع (Vendor Dashboard)** | `GET /api/vendors/dashboard` | `/vendors/dashboard` | `Vendor` model | إحصائيات + منتجات + حجوزات حديثة |
| **CRUD المنتجات (للأدمين/البائعين)** | `GET/POST /api/products/admin`, `GET/PUT/DELETE /api/products/admin/[id]` | `/admin/products`, `/admin/products/new`, `/products/create` | `Product` model | تحكم كامل بالصلاحيات (vendor يرى منتجاته فقط) |
| **إدارة المستخدمين (Admin Users)** | `GET /api/admin/users`, `PATCH /api/admin/users/[id]` | `/admin/users` | `User` model | بحث، فلترة، تغيير دور/حالة/تفعيل |
| **المدونة (Blog)** | `GET/POST /api/blog`, `GET /api/blog/[id]` | `/blog`, `/blog/[id]` | `BlogPost` model | Slug تلقائي، مسودات/منشور |
| **نظام CMS** | `GET/POST /api/cms/pages`, `GET/PUT/DELETE /api/cms/pages/[slug]` | `/pages/[slug]` | `CMSPage` model | Slug تلقائي، حالة draft/published |
| **قائمة الانتظار (Waitlist)** | `GET/POST /api/bookings/waitlist`, `DELETE /api/bookings/waitlist/[id]` | زر في صفحة المنتج + `/dashboard/waitlist` | `WaitlistItem` model | إشعار عند الإضافة، منع التكرار |
| **الإشعارات (Notifications)** | `GET /api/notifications`, `PATCH /api/notifications/[id]`, `PATCH /api/notifications/read-all`, `DELETE /api/notifications/[id]` | `/dashboard/notifications` | `Notification` model | تعليم كمقروء، حذف، قراءة الكل |
| **الخدمات (Services/Local Guide)** | `GET /api/services`, `GET /api/services/categories`, `POST /api/services/book` | `/services` + حجز في Dialog | `LocalGuideService` + `LocalGuideCategory` | 6 فئات، حجز ينشئ Booking |
| **إلغاء الحجز مع تحديث العقد** | `POST /api/bookings/[id]/cancel` | `/bookings/[id]/cancel` | Booking + Contract | **يحدث العقد إلى `expired`** (مصلح) |

---

## ⚠️ ميزات مبنية لكن **غير موصولة** أو **ناقصة جزئياً**

### 1. **Marketplace / منتجات البيع (Listing Type: Sale)**
| المكون | الحالة | المشكلة |
|----------|-------|---------|
| `Product.listingType` (rental/sale) | ✅ في Schema + API filter | حقل موجود، API يقبل `listing_type` |
| صفحة `/marketplace` | 🎨 UI فقط | تعرض **البائعين والحرفيين** فقط، لا تعرض منتجات للبيع |
| صفحة `/products` | 🔍 بحث فقط | لا يوجد فلتر `listingType` في UI |
| صفحة `/rentals` | 🔍 بحث فقط | لا يوجد فلتر `listingType` في UI |

**الحل:** إضافة فلتر "نوع القائمة" (كراء / شراء) في `ProductSearch` وربط `/marketplace` بعرض منتجات `listingType: 'sale'`.

---

### 2. **حجز الخدمات (Service Booking) — به Bug معروف**
| المكون | الحالة | المشكلة |
|----------|-------|---------|
| API `/api/services/book` | ✅ موجود | **سيفشل (500)** لأن التعليق في الكود يقول: `Booking.productId is required by the schema` — لكن `productId` في Booking اختياري (`String?`) لذا قد يعمل فعلياً |
| صفحة `/services` | ✅ UI + Dialog | يستدعي API الحجز |

**تحقق مطلوب:** اختبار حجز خدمة فعلياً — إذا نجح، إزالة التعليق المضلل.

---

### 3. **توقيع العقد — thiếu التحقق من Hash (ثغرة أمنية)**
| المكون | الحالة | المشكلة |
|----------|-------|---------|
| `computeContractHash` | ✅ موجود في `lib/contract-terms.ts` | يستخدم SHA-256 deterministic |
| `POST /api/contracts/[id]/sign` | ❌ **لا يتحقق من Hash** | يجب إعادة حساب hash من `terms` ومقارنته بـ `contractHash` المخزن قبل السماح بالتوقيع |
| إنشاء العقد (webhook + generate) | ✅ يحسب Hash | snapshot في generate route و webhook يختلفان قليلاً (escrow_status, تنسيق التواريخ) |

**الأولوية:** **حرجة** — بدون هذا، يمكن التلاعب ببنود العقد في DB قبل التوقيع.

---

### 4. **الإشعارات المكررة في Webhook — تم إصلاحه فعلياً**
| التقرير الأصلي | الواقع الحالي |
|---------------|--------------|
| "إشعار 'تم تأكيد الدفع' يُنشأ مرتين" | **خاطئ** — الإشعاران مختلفان:<br>1. خط 148-155: "تم تأكيد الدفع" (type: financial)<br>2. خط 259-266: "تم إنشاء عقد إيجارك" (type: booking) |

**الحالة:** ليس bug — إشعاران لأحداث مختلفة.

---

### 5. **ContractViewer — متغيرات حالة مكررة**
| التقرير الأصلي | الواقع الحالي |
|---------------|--------------|
| "isSigning و signing متغيران مكرران" | **مصلح** — الخط 60: `signingState` واحد بثلاث قيم: `'idle' | 'confirming' | 'signing'` |

---

### 6. **ContractTimeline — كود ميت (uppercase HELD)**
| التقرير الأصلي | الواقع الحالي |
|---------------|--------------|
| "snap.escrow_status === 'HELD' uppercase" | **مصلح** — الخط 124: `snap.escrow_status === 'held'` (lowercase) |

---

### 7. **Booking Cancel لا يحدث العقد**
| التقرير الأصلي | الواقع الحالي |
|---------------|--------------|
| "حالة العقد تبقى draft/signed" | **مصلح** — الأسطر 127-130: `db.contract.updateMany({ where: { bookingId: id, status: { in: ['draft', 'signed'] } }, data: { status: 'expired' } })` |

---

### 8. **Snapshot تناقض بين Generate و Webhook**
| Generate Route | Webhook (ensureContractForBooking) |
|----------------|-----------------------------------|
| `start_date`: `toISOString()` أو `undefined` | `start_date`: `?? null` |
| `end_date`: `toISOString()` أو `undefined` | `end_date`: `?? null` |
| `escrow_status`: `booking.escrowStatus` | `escrow_status`: `'held'` (ثابت) |
| `deposit_amount`: موجود ✅ | `deposit_amount`: موجود ✅ |

**التأثير:** طفيف — فقط تنسيق بيانات مختلفة في snapshot. لا يؤثر على الوظيفة.

---

### 9. **booking.depositAmount مفقود — تقرير خاطئ**
| التقرير الأصلي | الواقع |
|---------------|--------|
| "booking.depositAmount غير موجود في Prisma" | **الكود يستخدم `booking.product.depositAmount`** (منتج له الحقل) — لا يوجد وصول لـ `booking.depositAmount` |

---

## ❌ نماذج Prisma **يتيمة** (بدون APIs أو UI)

| النموذج | في Schema؟ | APIs؟ | UI؟ | ملاحظات |
|---------|-----------|-------|-----|---------|
| `DeliveryZone` | ✅ | ❌ | ❌ | للتوصيل — غير مستخدم |
| `Branch` | ✅ | ❌ | `/admin/branches` (صفحة وهمية) | صفحة admin موجودة لكن لا APIs |
| `ChatSession` | ✅ | ❌ | ❌ | لل챗bot — غير موصول |
| `ActivityLog` | ✅ | ❌ | ❌ | يكتب عبر `auditLog()` لكن لا UI للعرض |
| `PlatformRevenue` | ✅ | ❌ | ❌ | يكتب تلقائياً (commission, subscription, insurance) — لا dashboard |
| `PayoutRecord` | ✅ | ⚠️ جزئي | `/dashboard/payouts` + `/admin/payouts` | يعمل مع PayoutRequest |
| `RefundRecord` | ✅ | ⚠️ جزئي | لا UI مخصص | ينشأ عند الإلغاء مع escrow |
| `EmailLog` | ✅ | ❌ | ❌ | يكتب عبر `queueEmail()` — لا UI |
| `LocalGuideService` | ✅ | ✅ | `/services` | **مستعمل** |
| `LocalGuideCategory` | ✅ | ✅ | `/services` | **مستعمل** |
| `CMSPage` | ✅ | ✅ | `/pages/[slug]` | **مستعمل** |
| `BlogPost` | ✅ | ✅ | `/blog`, `/blog/[id]` | **مستعمل** |

---

## 🗑️ كود ميت موثق للحذف (من MASTERPLAN المرحلة 5)

### مجلد `lib/api/` بالكامل (16 ملف، 231 طريقة، 61% ميت)
```
lib/api/admin.ts          — لا يُستورد أبداً
lib/api/auth.ts           — لا يُستورد أبداً
lib/api/logistics.ts      — لا يُستورد أبداً
lib/api/notifications.ts  — لا يُستورد أبداً
lib/api/index.ts          — لا يُستورد أبداً
lib/api/payments.ts       — مسارات خاطئة
lib/api/products.ts       — مسارات خاطئة
lib/api/reviews.ts        — مسارات خاطئة
lib/api/bookings.ts       — مسارات خاطئة
lib/api/wallet.ts         — مسارات خاطئة
lib/api/sovereign-client.ts — غير مستخدم
lib/api/innovation.ts     — يُستورد (من 홈 + حرفيين) — **احتفظ**
lib/api/contracts.ts      — يُستورد (صفحة العقود) — **احتفظ**
lib/api/disputes.ts       — يُستورد (صفحة النزاعات) — **احتفظ**
lib/api/appeals.ts        — يُستورد (صفحة الاستئناف) — **احتفظ**
```

### 33+ مكون غير مستخدم
```
components/product-card.tsx (مكرر)
components/accessory-suggestions.tsx
components/hijri-calendar.tsx
components/id-upload.tsx
components/CommunityProductForm.tsx
components/damage-inspection.tsx
components/dispute-form.tsx (مكرر)
components/insurance-selector.tsx
components/booking-calendar.tsx
components/BookingStatusCard.tsx
components/chatbot.tsx (SovereignConcierge هو المستخدم)
components/communication/call-interface.tsx
components/booking/artisan-integration.tsx (استيراد مكسور)
components/trust/TrustScoreDashboard.tsx
components/wallet/wallet-dashboard.tsx
components/wallet/transaction-history.tsx
components/disputes/dispute-card.tsx
components/ui/interactive-product-card.tsx
components/ui/skeletons.tsx
components/ui/bento-grid.tsx
components/ui/3d-card.tsx
components/ui/spotlight.tsx
... والمزيد
```

### ملفات مكررة
```
src/app/                    — نسخة قديمة
public/public/              — مكرر
app/contracts/_id_/page.tsx — مكرر من contracts/[id]/page.tsx
```

---

## 🔴 فجوات حقيقية **حرجة** للإنتاج (P0)

| # | الفجوة | الملف/المكان | الحل |
|---|--------|--------------|------|
| 1 | **Rate Limiter في الذاكرة** | `lib/rate-limiter.ts` | استبدال بـ Redis (Upstash) — لا يعمل في multi-instance |
| 2 | **التحقق من Contract Hash عند التوقيع** | `app/api/contracts/[id]/sign/route.ts` | إضافة `recompute hash === stored hash` قبل السماح بالتوقيع |
| 3 | **Idempotency Keys** |عمليات مالية (checkout, release-escrow, refund, payout) | إضافة header `Idempotency-Key` + تخزين في DB مع TTL |
| 4 | **Face Photo ك Base64 في DB** | `app/api/verification/submit/route.ts` خط 113 | نقل لـ Cloudinary/S3 — حجم 5MB لكل صورة يكبر DB |
| 5 | **2FA حقول بلا تنفيذ** | `User.is2FaEnabled`, `User.twoFaSecret` | إما تنفيذ TOTP أو حذف الحقلين من Schema |
| 6 | **IDOR Audit شامل** | جميع API routes الحساسة | مراجعة كل endpoint: booking, contract, dispute, wallet, payout |

---

## 🟡 فجوات **مهمة** (P1)

| # | الفجوة | الحل المقترح |
|---|--------|-------------|
| 1 | **Marketplace Sale Products** | إضافة فلتر `listingType` في ProductSearch + تعديل `/marketplace` لعرض منتجات `sale` |
| 2 | **Double-Entry Ledger** | إضافة reconciliation job أو نموذج `LedgerEntry` للتدقيق المالي |
| 3 | **i18n (ar/fr/en)** | ملفات JSON للترجمات + دمج في `language-switcher` |
| 4 | **E2E Tests للمسار الكامل** | auth → booking → payment → contract → return |
| 5 | **Backup/DR Plan موثق** | RPO/RTO، خطوات الاستعادة، اختبار دوري |
| 6 | **Service Booking Bug** | اختبار حجز خدمة — إذا فشل، إصلاح `productId` requirement |

---

## 🟢 تحسينات **جودة/صيانة** (P2/P3)

| # | المهمة | الأولوية |
|---|--------|---------|
| 1 | حذف `lib/api/` + دمج 4 ملفات مفيدة في `lib/api.ts` | عالية |
| 2 | حذف 33+ مكون غير مستخدم | عالية |
| 3 | حذف ملفات مكررة (`src/app/`, `public/public/`, `_id_`) | عالية |
| 4 | قرار النماذج اليتيمة: APIs أو حذف | متوسطة |
| 5 | توحيد Snapshot بين generate و webhook | منخفضة |
| 6 | OpenAPI/Swagger من Zod schemas | متوسطة |
| 7 | a11y Audit (ARIA, focus, contrast) | متوسطة |
| 8 | README + CHANGELOG + Runbooks | متوسطة |

---

## 📊 ملخص: ما نسبة "يعمل" vs "مبني لكن معطل"؟

| الفئة | العدد | يعمل End-to-End | مبني لكن غير موصول | معطل/بها Bug |
|--------|-------|------------------|---------------------|--------------|
| **API Routes** | ~95 | ~85 | ~5 | ~5 |
| **Prisma Models** | 34 | 22 | 8 | 4 |
| **Pages** | ~83 | ~65 | ~10 | ~8 |
| **Components** | ~140 | ~100 | ~33 (ميت) | ~7 |

---

## 🎯 خطة العمل الفورية (الأسبوع الأول)

```bash
# 1. Rate Limiter → Redis (P0)
# 2. Contract Sign Hash Verification (P0)  
# 3. Idempotency Keys للعمليات المالية (P0)
# 4. Face Photo → Cloudinary (P0)
# 5. 2FA Decision: تنفيذ أو حذف حقول (P0)
# 6. IDOR Audit شامل (P0)

# 7. Marketplace listingType Filter (P1)
# 8. Service Booking Test + Fix (P1)
# 9. Dead Code Cleanup (P2) — lib/api/, unused components, duplicates
```

---

*تحليل بتاريخ 2026-12-09 — بناءً على مراجعة الكود الفعلي، ليس الوثائق القديمة*