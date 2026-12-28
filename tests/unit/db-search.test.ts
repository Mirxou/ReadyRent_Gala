// ═══════════════════════════════════════════════════════════════
// PHASE-I1 — اختبارات مساعد البحث غير الحسّاس (src/lib/db-search.ts)
// خالصة بلا DB: تتحكم في DATABASE_URL لكل حالة وتستعيد القيمة
// الأصلية دائماً (حتى عند الفشل) كي لا تتسرب بيئة اختبار إلى ملفات
// اختبار أخرى في نفس عملية bun test.
// العقد المثبَّت:
//   • postgres:// وpostgresql:// يُكتشفان PG؛ file: والغيار يُكتشفان SQLite
//   • ciContains يرسل mode: "insensitive" على PG حصراً
//   • على SQLite (والافتراضي بلا متغير بيئة) لا يتسرب mode إطلاقاً
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect, afterAll } from "bun:test";
import { ciContains, isPostgresDatabase } from "@/lib/db-search";

const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

/** يضبط DATABASE_URL مؤقتاً لجسم الاختبار ثم يستعيد الأصلي مهما حدث. */
function withDatabaseUrl(value: string | undefined, fn: () => void): void {
  if (value === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = value;
  try {
    fn();
  } finally {
    if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  }
}

afterAll(() => {
  // شبكة أمان أخيرة لو نسّى body استدعاء withDatabaseUrl في مستقبل
  if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
});

describe("isPostgresDatabase — كشف موفر قاعدة البيانات (I1)", () => {
  test("postgres:// وpostgresql:// يُكتشفان PostgreSQL", () => {
    withDatabaseUrl("postgres://user:pass@db:5432/readyrent", () => {
      expect(isPostgresDatabase()).toBe(true);
    });
    withDatabaseUrl("postgresql://user:pass@db:5432/readyrent", () => {
      expect(isPostgresDatabase()).toBe(true);
    });
  });

  test("file: (SQLite) وغياب المتغير يُكتشفان غير-PG", () => {
    withDatabaseUrl("file:./db/custom.db", () => {
      expect(isPostgresDatabase()).toBe(false);
    });
    withDatabaseUrl(undefined, () => {
      expect(isPostgresDatabase()).toBe(false);
    });
  });

  test("بادئة داخل الاسم لا تُخدع الكشف (xpostgres://)", () => {
    withDatabaseUrl("xpostgres://db/x", () => {
      expect(isPostgresDatabase()).toBe(false);
    });
    withDatabaseUrl("mysql://db:3306/x", () => {
      expect(isPostgresDatabase()).toBe(false);
    });
  });
});

describe("ciContains — فلتر البحث حسب الموفر (I1)", () => {
  test("على PostgreSQL يطلب mode: insensitive (ILIKE)", () => {
    withDatabaseUrl("postgresql://user:pass@db:5432/readyrent", () => {
      expect(ciContains("Ali")).toEqual({
        contains: "Ali",
        mode: "insensitive",
      });
    });
  });

  test("على SQLite يحمل contains فقط — لا mode يتسرب إلى Prisma", () => {
    withDatabaseUrl("file:./db/custom.db", () => {
      const filter = ciContains("Ali");
      expect(filter).toEqual({ contains: "Ali" });
      expect("mode" in filter).toBe(false);
    });
  });

  test("بلا DATABASE_URL يقع على فرع SQLite (سلوك اليوم)", () => {
    withDatabaseUrl(undefined, () => {
      const filter = ciContains("Ahmed");
      expect(filter).toEqual({ contains: "Ahmed" });
      expect("mode" in filter).toBe(false);
    });
  });

  test("نص بحث يحوي رموز LIKE (%) و(_) يمر كما هو في الفرعين", () => {
    withDatabaseUrl("file:./db/custom.db", () => {
      expect(ciContains("Toyota%_Corolla")).toEqual({
        contains: "Toyota%_Corolla",
      });
    });
    withDatabaseUrl("postgres://db/readyrent", () => {
      expect(ciContains("Toyota%_Corolla")).toEqual({
        contains: "Toyota%_Corolla",
        mode: "insensitive",
      });
    });
  });

  test("القيمة الأصلية لـ DATABASE_URL تُستعاد بعد كل حالة", () => {
    const before = process.env.DATABASE_URL;
    withDatabaseUrl("postgres://db/readyrent", () => {});
    expect(process.env.DATABASE_URL).toBe(before);
    withDatabaseUrl(undefined, () => {});
    expect(process.env.DATABASE_URL).toBe(before);
  });
});
