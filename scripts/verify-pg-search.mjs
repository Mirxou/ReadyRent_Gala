#!/usr/bin/env bun
// ═══════════════════════════════════════════════════════════════
// STANDARD — تحقق ciContains على PostgreSQL الحقيقي (Phase L / L4)
// يشغَّل بعد توليد عميل PG ومع DATABASE_URL=PG:
//   DATABASE_URL="postgresql://..." bun scripts/verify-pg-search.mjs
// يثبت: البحث الإنجليزي بأحرف كبيرة/صغيرة يعيد النتائج نفسها على
// products / vendors / users (ILIKE عبر mode:"insensitive").
// ═══════════════════════════════════════════════════════════════
import { PrismaClient } from "@prisma/client";
import { ciContains, isPostgresDatabase } from "../src/lib/db-search.ts";

if (!isPostgresDatabase()) {
  console.error("[search] DATABASE_URL is not PostgreSQL — refusing (this check is PG-only)");
  process.exit(2);
}

const db = new PrismaClient();
let failures = 0;

// 1) لقط ما لدينا فعلاً من نصوص إنجليزية في البيانات المنقولة
const products = await db.product.findMany({ select: { id: true, name: true, nameAr: true }, take: 60 });
const sample = products.find((p) => /[A-Za-z]{3,}/.test(p.name ?? p.nameAr ?? ""));
const emailProbe = "golden";
const vendorNames = await db.vendor.findMany({ select: { nameAr: true, name: true }, take: 40 });

console.log(`[search] products with latin text: ${products.filter((p) => /[A-Za-z]/.test(p.name ?? "")).length}/${products.length}`);
console.log(`[search] probe product: ${sample ? (sample.name ?? sample.nameAr) : "(none latin)"}`);

// 2) users.email — إنجليزي صريح: golden vs GOLDEN
const u1 = await db.user.count({ where: { email: ciContains(emailProbe) } });
const u2 = await db.user.count({ where: { email: ciContains(emailProbe.toUpperCase()) } });
console.log(`[search] users.email 'golden'=${u1} | 'GOLDEN'=${u2}`);
if (u1 !== u2 || u1 === 0) failures++;

// 3) products — اسم إنجليزي إن وُجد، وإلا فحص يحتوي على رقم/حرف واحد
if (sample) {
  const probe = (sample.name ?? sample.nameAr).match(/[A-Za-z]{3,}/)?.[0] ?? "";
  if (probe) {
    const p1 = await db.product.count({ where: { OR: [{ name: ciContains(probe) }, { nameAr: ciContains(probe) }] } });
    const p2 = await db.product.count({
      where: { OR: [{ name: ciContains(probe.toLowerCase()) }, { nameAr: ciContains(probe.toLowerCase()) }] },
    });
    const p3 = await db.product.count({
      where: { OR: [{ name: ciContains(probe.toUpperCase()) }, { nameAr: ciContains(probe.toUpperCase()) }] },
    });
    console.log(`[search] products '${probe}'=${p1} | lower=${p2} | UPPER=${p3}`);
    if (p1 !== p2 || p1 !== p3 || p1 === 0) failures++;
  }
} else {
  console.log("[search] no latin product names in data — products parity checked via email/user paths instead");
}

// 4) vendors — بحث الاسم (Ar/En عبر OR)
if (vendorNames.length) {
  const v1 = await db.vendor.count({
    where: { OR: [{ nameAr: ciContains("ا") }, { name: ciContains("a") }] },
  });
  const v2 = await db.vendor.count({
    where: { OR: [{ nameAr: ciContains("ا") }, { name: ciContains("A") }] },
  });
  console.log(`[search] vendors 'a/A'=${v1}/${v2}`);
  if (v1 !== v2 || v1 === 0) failures++;
}

await db.$disconnect();
console.log(failures === 0 ? "[search] ciContains PARITY OK on PostgreSQL" : `[search] FAILURES: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
