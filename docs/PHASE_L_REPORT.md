# PHASE_L_REPORT — القطع الفعلي وتجربة PostgreSQL (feat/phase-l-postgres-cutover-verify)

> تنفيذ حرفي لـ `docs/POSTGRES_CUTOVER_RUNBOOK.md` من `main @ 3637c2e` — دون فقدان
> بيانات SQLite ودون كسر مسار التراجع. البيئة: PostgreSQL 16.4 محلي حقيقي
> (zonky embedded binaries، المنفذ 5544) — Docker غير متاح في بيئة التنفيذ.

## 1) البوابة النهائية (L5) — كلها خضراء

| الفحص | النتيجة |
|---|---|
| `bun run lint` | 0 أخطاء (exit 0) |
| `npx tsc --noEmit` (مخطط SQLite) | exit 0 |
| `next build` بمخطط PostgreSQL (فحص أنواع كامل) | exit 0 — 0 أخطاء TS تحت BigInt |
| `bunx prisma validate` (SQLite + PostgreSQL) | كلاهما valid |
| `bun test tests/unit/` | **197/197** (542 expect) |
| `bun scripts/check-money-invariants.mjs` | **PASS** |

## 2) تكافؤ البيانات SQLite ↔ PostgreSQL (scripts/export-sqlite-to-pg.mjs)

نقل كل النماذج الـ44 بمعرّفات وتواريخ وأرصدة حرفية، بترتيب FK مشتق آلياً من
SQL خط الأساس (topological sort) — **idempotent**: أُعيد تشغيله 3 مرات بنفس النتيجة.

| الجدول | SQLite | PG | مجال المال (مطابق دزداً بدزاد) |
|---|---|---|---|
| users | 131 | 131 | walletBalance **1,042,490 = 1,042,490** |
| products | 47 | 47 | pricePerDay 284,200 / deposit 236,000 |
| bookings | 103 | 103 | totalPrice 3,146,420 / cyclePrice 252,000 |
| transactions | 401 | 401 | amount **5,359,430 = 5,359,430** |
| payments | 240 | 240 | amount 3,120,860 |
| platform_revenue | 65 | 65 | amount **73,838** (يطابق ground-truth حرفياً) |
| payout_records | 53 | 53 | amount 378,000 |
| contracts | 92 | 92 | — |
| insurance_claims | 0 | 0 | claimed/approved 0=0 |
| باقي النماذج (39) | متطابقة | متطابقة | ✓ |

`[verify] PARITY OK — all counts & money sums match` (×3)

## 3) التدفقات الحية على PostgreSQL (L4) — كلها ناجحة على خادم إنتاجي (standalone)

- `/api/health` → `{"status":"ok","database":"connected","schema":"ok"}`
- `/api/stats` → 47 منتج/5 بائعين (أرقام حية) — `/api/reviews` → صفوف حقيقية
- SSR `/products/[id]` → HTTP 200، الاسم العربي والسعر في الحمولة
- تسجيل دخول → حمولة جلسة `walletBalance: 16490` **كرقم JSON سليم**
- `/api/wallet` → رصيد + معاملات + escrowHeld 221,160 (رقم)
- حجز (خيمة 1000 دج/يوم) → 201 pending → سداد من المحفظة → **201 confirmed,
  escrow `held`, charge 6000 (كراء 1000 + وديعة 5000), الرصيد `16490 − 6000 = 10490`**،
  قيدا دفتر `EXPENDITURE 6000` + `ESCROW_HELD 6000` + إيراد منصة `commission 100`
- **صفر** أخطاء PRAGMA في سجلات الخادم (بوابة DataSource — Phase D3)
- **صفر** أخطاء BigInt/تسلسل JSON في سجلات الخادم
- `ciContains`: golden/GOLDEN = 98/98 مستخدم، Wedding في المنتجات 2/2/2، بائعون 31/31

## 4) حصيلة تدقيق BigInt (L2) — اكتشافان معماريان

1. **مكون `$extends({ result })` معطوب بصمت في بيئتنا** (Prisma 6.19.3 تحت bun
   وnode: الحقول المحسوبة لا تُنتخب ولا تُحسب). الحل المعتمد: **`$extends({ query })`**
   — `src/lib/money/pg-bigint-guard.ts` يعمّق-يحوّل كل ناتج استعلام (قراءات،
   `$transaction`، aggregate/groupBy) bigint→number. على SQLite لا-عملية.
   النتيجة: استجابات JSON وRSC لا ترى bigint إطلاقاً — مُثبت في §3.
2. **المخططان متماثلان نوعياً الآن**: كل الكود يمر `tsc` تحت **الاثنين** (كان 83+ خطأ
   تحت أنواع PG قبل Phase L). الحدود الثابتة: `postMoneyEvent` واجهة `MoneyTx`
   الهيكلية + `Number()` عند حدود التجميع/العرض (19 موقعاً موثقة بتعليق درع Phase L).

## 5) حصيلة جانبية — إصلاحات بيانات قبل النقل (لم يكن النقل سينجح بدونها)

| الاكتشاف | الإجراء |
|---|---|
| `bookings.bundle_id` غائب عن db الحية (انجراف مخطط) | `prisma db push` — عمود nullable إضافي |
| قيد `users.phone UNIQUE` غير مفروض | فحص التكرارات (صفر تكرار/126 NULL) ثم push |
| **786 صف `email_logs` مكرر** (LATE_WARNING لحجزين عالقين — سباق check-then-insert في late-check قبل فرض القيد الفريد) | dedup (أُبقي أقدم صف لكل اقتران: 788→2) + فرض القيد + **تصلّب الكود**: التقاط P2002 في `late-check.ts` (القيد الفريد هو الحارس النهائي) |

نسخ احتياطية قبل كل خطوة في `backups/` (خارج git):
`custom.db.2026-12-31T08-25-18 (SHA-256 d56eb902…)` → `…08-42-44 (1d27de07…)` +
`sqlite-dump-*.json` (SHA-256 مدونة لكل dump).

## 6) الملفات المُلتزمة

- `prisma/pg-migrations/0_init_pg/migration.sql` — خط الأساس (44 جدولاً/69 فهرساً/46 FK/24 BIGINT) + `README.md` (كيف يصير `prisma/migrations/000000000000_baseline` يوم القطع)
- `src/lib/money/pg-bigint-guard.ts` + `src/lib/db.ts` + حدود `Number()` في 25 ملفاً
- `scripts/export-sqlite-to-pg.mjs` + `scripts/verify-pg-search.mjs`
- `docs/PHASE_L_REPORT.md` (هذا الملف)

## 7) التراجع (لا تغيير) — RUNBOOK §7 صالح حرفياً

لم يُقلَّب شيء دائم: `prisma.config.ts` على `schema.prisma`، `DATABASE_URL=.env` على
`file:`، والعميل المولَّد النهائي SQLite. التراجع = استعادة نسخة `backups/` إلى
`db/custom.db` فقط.

## 8) ما تبقى ليوم القطع الفعلي (خارج Phase L عمداً)

1. تشغيل حاوية `postgres:16-alpine` (أو مُدار) وفق §3 — env `POSTGRES_PASSWORD`.
2. نقل الخط الأساس إلى `prisma/migrations/` + قفل `postgresql` (README الجديد).
3. `DATABASE_URL=…` + سطر `schema:` في `prisma.config.ts` + `prisma generate` + بناء.
4. **بند 4 (§8)**: المخزن العابر المشترك (rate-limit/OTP/أقفال) في الذاكرة — نسخة
   تطبيق واحدة إلزامية حتى ترحيله إلى جدول PG/Redis.
5. ترقية أعمدة JSON النصية إلى `jsonb` + فهارس GIN — مؤجلة عمداً بعد استقرار القطع.
