import { PrismaClient } from "@prisma/client"
import { logger, errorMessage } from "@/lib/logger";
import { bigintReadGuard } from "@/lib/money/pg-bigint-guard";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaDb | undefined
}

// ═══ VICTORY-V2 — تصليد SQLite (موجّهات R-1 #47/#50) ═══
// • سجل query يُفعَّل فقط عند الطلب (PRISMA_QUERY_LOG=1): لا ضجيج
//   سجلات في الإنتاج ولا بيانات مستخدمين تُطبع في السجلات.
// • WAL + busy_timeout يُثبَتان مرة واحدة لكل عملية — WAL يُخزَّن
//   في ملف القاعدة نفسه فيعمّ كل الاتصالات اللاحقة (درع ضد
//   SQLITE_BUSY تحت الكتابة المتزامنة)، وbusy_timeout درع اتصال
//   التهيئة (5 ثوان).
//
// ═══ PHASE L — درع BigInt على PostgreSQL (RUNBOOK §6) ═══
// $extends bigintReadGuard يعمّق-يحوّل نتائج كل استعلام عبر `db`
// إلى number على أي مخطط (no-op على SQLite، bigint→number على PG)
// — فلا استجابة JSON ولا حمولة RSC ترى bigint إطلاقاً، وداخل
// $transaction وaggregate كذلك. المصدر: src/lib/money/pg-bigint-guard.ts
type PrismaDb = ReturnType<typeof createPrismaDb>
function createPrismaDb() {
  return new PrismaClient({
    log: process.env.PRISMA_QUERY_LOG === '1' ? ['query'] : ['warn', 'error'],
  }).$extends(bigintReadGuard)
}

export const db: PrismaDb = globalForPrisma.prisma ?? createPrismaDb()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

async function hardenSqlite(): Promise<void> {
  // $queryRawUnsafe لا $executeRawUnsafe — فـ PRAGMA يُرجع صفاً،
  // وexecute يرفض النتائج في SQLite (خطأ P2010).
  await db.$queryRawUnsafe('PRAGMA journal_mode = WAL')
  await db.$queryRawUnsafe('PRAGMA busy_timeout = 5000')
}

// التصليد كسول: لا I/O عند الاستيراد — db.ts مستورد من 102 وحدة والـI/O
// يعمل فقط حين يطلبه instrumentation.register() صراحة قبل أول مسار DB حقيقي.
// استدعاء متعدد يعيد الوعد ذاته (مرة واحدة لكل عملية).
let hardeningPromise: Promise<void> | null = null;

// ─── PHASE-D3: بوابة DataSource ───
// PRAGMA هي لغة SQLite حصراً — على PostgreSQL تصطدم P2010 عند
// الإقلاع وتقتل الحاوية قبل أول طلب. البوابة صارمة على بادئة
// `file:` (الموحّد الوحيد لمسارات SQLite في Prisma): أي مستقبل
// آخر (postgres:/mysql:) يتخطى التصليد بأمان بدل الانهيار.
const IS_SQLITE_DATASOURCE = process.env.DATABASE_URL?.startsWith('file:') ?? false;

export function ensureSqliteHardening(): Promise<void> {
  if (!IS_SQLITE_DATASOURCE) {
    // مصدر بيانات غير SQLite — لا PRAGMA أبداً. debug فقط (السياق
    // غير تشغيلي، فلا ضجيج في سجلات الإنتاج).
    hardeningPromise ??= Promise.resolve().then(() => {
      logger.debug('db', 'non-SQLite datasource (DATABASE_URL not file:) — SQLite hardening skipped');
    });
    return hardeningPromise;
  }
  hardeningPromise ??= hardenSqlite().catch((e) => {
    logger.error('db', 'sqlite hardening (WAL/busy_timeout) failed:', { error: errorMessage(e) })
  });
  return hardeningPromise;
}
