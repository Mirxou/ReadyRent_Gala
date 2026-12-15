import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * SEC-VICTORY / QUALITY (P0): مفتاح package.json#prisma أُهمل رسمياً
 * وسيُزال في Prisma 7 — الترحيل إلى ملف الإعداد القياسي.
 * ملاحظة: مع وجود ملف الإعداد، Prisma يتوقف عن تحميل .env تلقائياً
 * لذا الاستيراد الصريح لـ dotenv/config في الأعلى إلزامي.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'bun prisma/seed.ts',
  },
  datasource: {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- القالب يوثق .env؛ سقوطه إلى المسار المحلي الافتراضي
    url: process.env.DATABASE_URL ?? 'file:db/custom.db',
  },
});
