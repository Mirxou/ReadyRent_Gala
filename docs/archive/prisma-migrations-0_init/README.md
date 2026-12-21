# أرشيف prisma/migrations (0_init) — قرار معماري موثق

**التاريخ:** 2026-12-21 · **البند:** dual_schema_transition_paths (incomplete_migration)

## لماذا أُرشفت؟
كانت `prisma/migrations/0_init/migration.sql` قديمة (تفتقد 7 جداول و15 عموداً وأسقطت
قيد فريد users.phone) ولم تُطبَّق قط على أي قاعدة (لا جدول _prisma_migrations في أي بيئة)،
بينما كل مسارات التشغيل الفعلية تستخدم `prisma db push`:
- `entrypoint.sh` (P0-3) — db push idempotent عند كل إقلاع الحاوية
- `.zscripts/build.sh` — db push على قاعدة جديدة فارغة
- `package.json` → `db:push`

## الآلية الرسمية
`prisma db push` هو مصدر الحقيقة الوحيد للمخطط (SQLite الآن، وتُقاس صلاحيته عبر
`/api/health` حقل schema:ok). الوثيقتان اللتان وصفا `migrate deploy` عُدّلتا:
`docs/production-plan/02-INFRASTRUCTURE-DEPLOYMENT.md` و`06-GO-LIVE-CHECKLIST.md`.

## عند الانتقال إلى PostgreSQL مستقبلاً
الانتقال إلى migrate يتطلب أساساً صحيحاً يُولَّد حينها من المخطط الحالي
(`prisma migrate diff --from-empty --to-schema-datamodel` → baseline
ثم `prisma migrate resolve --applied`). لا تُعد تشغيل ملف 0_init الأرشيفي أبداً.
