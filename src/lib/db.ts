import { PrismaClient } from "@prisma/client"
import { logger } from "@/lib/logger";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// ═══ VICTORY-V2 — تصليد SQLite (موجّهات R-1 #47/#50) ═══
// • سجل query يُفعَّل فقط عند الطلب (PRISMA_QUERY_LOG=1): لا ضجيج
//   سجلات في الإنتاج ولا بيانات مستخدمين تُطبع في السجلات.
// • WAL + busy_timeout يُثبَتان مرة واحدة لكل عملية — WAL يُخزَّن
//   في ملف القاعدة نفسه فيعمّ كل الاتصالات اللاحقة (درع ضد
//   SQLITE_BUSY تحت الكتابة المتزامنة)، وbusy_timeout درع اتصال
//   التهيئة (5 ثوان).
export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.PRISMA_QUERY_LOG === '1' ? ['query'] : ['warn', 'error'],
  })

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

export function ensureSqliteHardening(): Promise<void> {
  hardeningPromise ??= hardenSqlite().catch((e) => {
    logger.error('db', 'sqlite hardening (WAL/busy_timeout) failed:', { error: e instanceof Error ? e.message : String(e) })
  });
  return hardeningPromise;
}
