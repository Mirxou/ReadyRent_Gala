# POSTGRES_CUTOVER_RUNBOOK — القطع الفعلي إلى PostgreSQL (Phase I2)

> هذا الدليل يخص **يوم القطع فقط**. التطوير اليومي وCI يواصلان `prisma/schema.prisma`
> (SQLite) — لا شيء تغيّر عليهما في Phase I.
>
> المواد المُسلَّمة في Phase I:
> | المادة | الملف | الحالة |
> |---|---|---|
> | بحث غير حسّاس لحالة الأحرف (بند 2) | `src/lib/db-search.ts` + 3 مسارات + `tests/unit/db-search.test.ts` | **منفّذ ويعمل اليوم** |
> | شقيق PostgreSQL بـ BigInt (بند 1) | `prisma/schema.postgresql.prisma` — 44 نموذجاً، 24 عمود مال `Int→BigInt` على 20 نموذجاً | **متحقَّق منه: `prisma validate` أخضر** |
> | خط أساس migrate + القطع + التراجع (بند 3) | هذا الملف | إجراء يوم القطع |
> | المخزن العابر المشترك (بند 4) | §8 أدناه | **متطلب معروف — لا يُقلَّب متعدد النسخ قبله** |

---

## 0) المتطلبات المسبقة

- PostgreSQL 16 (حاوية `postgres:16-alpine` أو مُدار)، `bun` 1.3.x، الوصول للخادم الحالي.
- نسخة `main` بالضبط عند commit Phase I (كل ما بعده يُفترض خضراً: lint/tsc/unit/money-invariants).
- صلاحية كتابة على `.env` الإنتاجي ومتغيرات البيئة في `docker-compose`/المنسِّق.
- **قرار معماري واحد قبل البدء** (§6): BigInt أم Int على أعمدة المال. الافتراضي في الشقيق: BigInt.

## 1) نسخة احتياطية SQLite إلزامية (خطوة أولى، لا تُتخطى)

```bash
bun scripts/backup-sqlite.mjs
# تحقق: ملف في backups/ يحمل تاريخاً + حجمه > 0، ثم خذ نسخة خارج الجهاز:
#   scp backups/<latest>.db backup-host:/readyrent/$(date -u +%F)-pre-pg.db
```

- احتفظ بالنشر الحالي يعمل على SQLite **أثناء** كل التحضير — القطع نفسه دقائق.
- إن فشل أي خطوة لاحقة: تراجع فوراً (§7) — لا "نصف قطع".

## 2) فحص التكافؤ قبل النقل (Ground truth)

```bash
# جرد الصفوف والإجماليات المالية على SQLite قبل النقل — يُعاد نفس الأمر بعد النقل ويُقارن
bun scripts/db-groundtruth.mjs   # أو عدّاد يدوي لكل جدول
bun scripts/check-money-invariants.mjs   # يجب PASS على SQLite قبل أي شيء
```

سجّل في ملف ملاحظات القطع: عدد صفوف كل نموذج، `SUM(amount)` لكل من
`Transaction / PlatformRevenue / LedgerEntry`، ورصيد محفظة عينة واحدة على الأقل.
هذه هي أرقام المقارنة الإلزامية بعد النقل (§6 خطوة التحقق).

## 3) تدوير PostgreSQL

```yaml
# أضف خدمة إلى docker-compose.prod.yml (أو استخدم قاعدة مُدارة):
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: readyrent
      POSTGRES_USER: readyrent
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set}
    volumes:
      - pg-data:/var/lib/postgresql/data
    restart: always
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U readyrent']
      interval: 10s
      retries: 6
```

```bash
DATABASE_URL="postgresql://readyrent:***@postgres:5432/readyrent?schema=public&connection_limit=20"
```

> `connection_limit=20` مع نسخة تطبيق واحدة كافية؛ ارفعه فقط بعد حل §8.

## 4) خط أساس prisma migrate (لا `db push` على PG — قرار موثّق في رأس schema.prisma)

```bash
# 4.1 ولّد SQL خط الأساس من الشقيق (لا يحتاج قاعدة حية):
bunx prisma migrate diff \
  --from-empty \
  --to-schema prisma/schema.postgresql.prisma \
  --script > prisma/migrations/000000000000_baseline/migration.sql
# (على إصدارات CLI الأقدم استخدم --to-schema-datamodel بنفس المعنى)

# 4.2 ثبّت مزوّد القفل:
echo 'provider = "postgresql"' > prisma/migrations/migration_lock.toml

# 4.3 طبّق خط الأساس على القاعدة الفارغة:
DATABASE_URL="postgresql://readyrent:***@postgres:5432/readyrent" \
  bunx prisma migrate deploy --schema=prisma/schema.postgresql.prisma
```

- بهذا يملك PG تاريخ هجرات حقيقي من اليوم الأول؛ كل تغيير لاحق للمخطط
  يمر عبر `prisma migrate dev --schema=...` ثم `migrate deploy` في الإنتاج.
- **لا تستخدم `db push` على PG إطلاقاً** — هو ما أبقى SQLite بلا تاريخ والسبب في هذا البند أصلاً.

## 5) نقل البيانات (لمرة واحدة، قبل فتح الحركة)

عند حجم البيانات الحالي: تصدير/استيراد سكربتي من Prisma client إلى Prisma client
(قراءة SQLite بالعميل المولَّد من `schema.prisma`، كتابة PG بالعميل المولَّد من
`schema.postgresql.prisma`، بنفس ترتيب الجداول المتبع في `scripts/seed-wipe.ts`
حتى لا تكسر FK). **هذا السكربت (`scripts/export-sqlite-to-pg.mjs`) متعمد تأجيله
للتنفيذ يوم القطع على نسخة حية حديثة** — كتابته مبكراً ضد snapshot قديم =
سكربت كاذب.

فحص ما بعد الاستيراد (إلزامي قبل الخطوة 6):
```bash
DATABASE_URL="postgresql://.../readyrent" bun scripts/check-money-invariants.mjs   # PASS
# قارن أرقام §2: عدد الصفوف لكل جدول متطابق، مجموع المال متطابق دزداً بدزاد،
# رصيد عينة المحفظة متطابق.
```

## 6) قلب النسخة إلى PG + أثر BigInt على الكود (اقرأ قبل القلب)

القلب الفعلي = 3 سطور: `DATABASE_URL` في البيئة + سطر `schema:` في
`prisma.config.ts` → `'prisma/schema.postgresql.prisma'` + `bunx prisma generate`
ثم إعادة بناء الصورة. **لكن** أولاً حسم §0:

- **BigInt (افتراضي الشقيق):** Prisma يعيد `bigint` لا `number`، و
  `JSON.stringify(bigint)` **يرمي TypeError** — أي رد JSON يحمل مالاً خاماً ينفجر.
  امسح حدود JSON قبل القلب:
  ```bash
  rg -n "walletBalance|totalPrice|cyclePrice|pricePerDay|depositAmount|claimedAmount|approvedAmount|balanceAfter" src --type ts \
    | rg -v "test|spec"
  ```
  نقطة الاختناق المركزية: `src/lib/money/post-money-event.ts` (حساب الأرصدة) +
  الرسائل التي تسلسل الأرصدة (wallet، admin/users الذي يختار `walletBalance`،
  transactions/treasury، payouts، insurance claims، analytics revenue). الحل
  الموحّد: `Number(row.field)` عند حدود الاستجابة فقط — الحساب يبقى داخل
  `postMoneyEvent` حصراً (هذا هو سبب وجوده منذ Phase A).
- **Int (خيار التراجع عن BigInt):** إن كان مسح الحدود أعلاه غير مكتمل يوم القطع،
  ولّد شقيقاً مؤقتاً بـ Int (بدّل `BigInt`→`Int` في الشقيق) — صفر تغيير كود، مع
  قبول سقف `2,147,483,647` دزداً للصف (~15.9M$)؛ القرار يُراجع عند اقتراب الأرصدة
  من مليار. **لا تخلط الخيارين على نفس الجدول بعد النقل.**
- الحقول المقصّاة عمداً من BigInt (ليست مالاً): `trustScore`، العدادات
  (`totalSales` = عدد العمليات لا قيمة)، `rating` Float، `aiScore`، … —
  القائمة الكاملة في رأس `prisma/schema.postgresql.prisma`.

بعد القلب: `/api/health` أخضر → smoke يدوي (دخول، محفظة، حجز، topup sandbox،
webhook تجريبي) → أعِد §2 وقارن بالأرقام المسجلة.

## 7) التراجع (Rollback) — لا يوجد "تراجع جزئي"

```bash
# 1. أوقف التطبيق (ليس PG — اترك بياناته للتشريح)
docker compose -f docker-compose.prod.yml stop app
# 2. أعِد نسخة §1 إلى db/custom.db و DATABASE_URL=file:/app/data/custom.db
#    وأعد سطر schema: في prisma.config.ts إلى prisma/schema.prisma
# 3. bunx prisma generate && أعد بناء الصورة && أطلق التطبيق
# 4. تحقق: /api/health + check-money-invariants.mjs على SQLite = PASS
```

سبب الخلل على PG يبقى محفوظاً (سجلات + قاعدة PG لم تُمس) للإصلاح ومحاولة قطع أحدث.

## 8) البند 4 — المخزن العابر المشترك (شرط متعدد النسخ، ليس شرط القطع الأول)

`src/lib/rate-limiter.ts`، `src/app/api/auth/phone/_otp-store.ts`،
`src/lib/keyed-lock.ts` — خرائط ذاكرة داخل العملية. صحيحة لنسخة واحدة (المشروع
اليوم نسخة واحدة: compose يشغّل `app` واحداً). **حتى تنقلها إلى جدول PG أو Redis:
لا تشغّل أكثر من نسخة تطبيق واحدة** — وإلا تصبح حدود المعدل وOTP والأقفال
مزوّرة لكل-نسخة (قفل تجنّب التزامن يفشل عبر نسختين).

## 9) ما لم يُنجز في Phase I عمداً (لا تعتبره نسياناً)

1. `scripts/export-sqlite-to-pg.mjs` — يوم القطع على بيانات حية (§5).
2. قلب `prisma.config.ts` و`DATABASE_URL` — لا يُقبل سلفاً؛ هو لحظة القطع نفسها.
3. ترقية أعمدة JSON النصية (مثل `Artisan.specialties`) إلى `Json/jsonb` +
   فهارس GIN — مؤجّلة عمداً حتى يستقر القطع (رأس الشقيق).
4. نسخة CI على PG (job اختياري بمصفوفة) — بعد أول قطع ناجح.
