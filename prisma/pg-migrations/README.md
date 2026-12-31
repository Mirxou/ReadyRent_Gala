# prisma/pg-migrations/ — خط أساس PostgreSQL (Phase L)

هذا المجلد يحمل SQL خط الأساس لـ PostgreSQL، مُولَّداً من الشقيق
`prisma/schema.postgresql.prisma` (44 نموذجاً / 24 عمود مال BigInt).

## الملفات

- `0_init_pg/migration.sql` — ناتج:
  `bunx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.postgresql.prisma --script`
  (أعيد توليده دائماً من الشقيق — لا تُحرَّر يدوياً أبداً).

## لماذا مجلد مخصص (لا prisma/migrations)؟

التطوير اليومي وCI يواصلان SQLite عبر `prisma/schema.prisma` (قرار موثّق
في رأس الشقيق وفي `docs/POSTGRES_CUTOVER_RUNBOOK.md`). وضع خط أساس PG
داخل `prisma/migrations/` يتطلب `migration_lock.toml` بمزوّد
`postgresql` — وهذا يربك أي `prisma migrate` لاحق على SQLite. المجلد
المخصص يبقي الافتراضي سليماً حتى يوم القطع الفعلي.

## يوم القطع (وفق RUNBOOK §4 — نقل واحد إلزامي)

```bash
# 1) انقل خط الأساس إلى مسار الهجرات الرسمي:
mkdir -p prisma/migrations/000000000000_baseline
cp prisma/pg-migrations/0_init_pg/migration.sql \
   prisma/migrations/000000000000_baseline/migration.sql
printf 'provider = "postgresql"\n' > prisma/migrations/migration_lock.toml

# 2) طبّقه على قاعدة PG فارغة:
DATABASE_URL="postgresql://readyrent:***@HOST:5432/readyrent?schema=public&connection_limit=20" \
  bunx prisma migrate deploy --schema=prisma/schema.postgresql.prisma

# 3) تحقق: bun scripts/check-money-invariants.mjs (بعد نقل البيانات، RUNBOOK §5)
```

## التحقق على بيئة محلية (Phase L)

`scripts/export-sqlite-to-pg.mjs` يطبّق نفس الملف على PostgreSQL محلي
(zonky binaries أو docker) ثم يتحقق من تكافؤ الصفوف وأرصدة المال دزداً
بدزاد قبل أي قطع حقيقي.
