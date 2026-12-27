// ═══════════════════════════════════════════════════════════════
// scripts/check-money-invariants.mjs — فاحص ثوابت المال (قراءة فقط)
//
// B1+B3 (Phase B): يجيب على سؤالين بلا مجاملة:
//   (1) هل بقيت كتابة رصيد خام (increment/decrement) خارج سدّ
//       post-money-event.ts؟ — فحص سكوني على src/ (صفر مسموح)
//   (2) هل حالة قاعدة البيانات سليمة مالياً؟
//       • حجوزات محتجزة (escrow=held) بلا دفعة محتجزة مطابقة
//       • عقود مكررة لنفس الحجز (يجب 0 — مغلق بـ @@unique منذ Phase A)
//       • حجوزات عالقة في overdue وضمانها ما يزال held (تقرير حالة —
//         Phase A فتح باب التحرير لها، لكن وجودها مؤشر متابعة)
//       • أرصدة محافظ سالبة (يجب 0 — صار مستحيلاً عبر postMoneyEvent)
//
// قراءة فقط: readonly:true على قاعدة SQLite — لا كتابة أبداً.
// الاستخدام: bun scripts/check-money-invariants.mjs [dbPath]
//            (الافتراضي: db/custom.db — مرآة CI: /tmp/verify_phase_b.db)
// الخروج: 0 = كل الثوابت الصلبة سليمة، 1 = اختراق ثابت صلب.
// ═══════════════════════════════════════════════════════════════
import { Database } from "bun:sqlite";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

// ── (1) الفحص السكوني: صفر كتابات رصيد خام خارج السدّ ──
const RAW_WRITE = /walletBalance\s*:\s*\{\s*(?:increment|decrement)/;
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let stat;
    try {
      stat = statSync(p);
    } catch {
      continue;
    }
    if (stat.isDirectory()) walk(p, out);
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const SEAM = "src/lib/money/post-money-event.ts";
const offenders = walk("src")
  .filter((f) => f.replaceAll("\\", "/") !== SEAM)
  .filter((f) => RAW_WRITE.test(readFileSync(f, "utf8")));

console.log("── (1) static: raw walletBalance writes outside the seam ──");
if (offenders.length === 0) {
  console.log("PASS: 0 raw writes outside post-money-event.ts");
} else {
  console.log("FAIL: raw balance writes outside the seam:");
  for (const f of offenders) console.log("  -", f);
}

// ── (2) فحص قاعدة البيانات ──
const DB_PATH = process.argv[2] ?? "db/custom.db";
console.log(`── (2) runtime invariants on ${DB_PATH} ──`);
const db = new Database(DB_PATH, { readonly: true });

let hardFailures = 0;
const check = (label, sql, expectZeroFatal, warnOnly = false) => {
  const rows = db.prepare(sql).all();
  const n = rows.length;
  if (n === 0) {
    console.log(`PASS: ${label} (0)`);
    return;
  }
  if (warnOnly) {
    console.log(`WARN: ${label} (${n}) — تقرير حالة غير قاتل`);
    for (const r of rows.slice(0, 10)) console.log("  -", JSON.stringify(r));
  } else {
    hardFailures += n;
    console.log(`FAIL: ${label} (${n})`);
    for (const r of rows.slice(0, 10)) console.log("  -", JSON.stringify(r));
  }
};

// أ) حجز محتجز بلا دفعة محتجزة مطابقة (مال معلق بلا سند)
check(
  "held bookings without a held Payment",
  `SELECT b.id, b.user_id, b.total_price FROM bookings b
   WHERE b.escrow_status = 'held'
     AND NOT EXISTS (
       SELECT 1 FROM payments p
       WHERE p.booking_id = b.id AND p.escrow_status = 'held'
     )`,
  true
);

// ب) عقود مكررة لنفس الحجز — يجب 0 (قيد @@unique منذ Phase A)
check(
  "duplicate contracts per booking",
  `SELECT booking_id, COUNT(*) AS n FROM contracts
   GROUP BY booking_id HAVING COUNT(*) > 1`,
  true
);

// ج) أرصدة محافظ سالبة — يجب 0
check(
  "negative wallet balances",
  `SELECT id, email, wallet_balance FROM users WHERE wallet_balance < 0`,
  true
);

// د) حجوزات عالقة overdue + ضمان محتجز — تقرير (قابلة للتحرير منذ Phase A)
check(
  "bookings stuck in overdue with escrow held",
  `SELECT id, user_id, end_date FROM bookings
   WHERE status = 'overdue' AND escrow_status = 'held'`,
  true,
  true
);

db.close();

if (hardFailures > 0) {
  console.log(`RESULT: FAIL — ${hardFailures} violated row(s)`);
  process.exit(1);
}
console.log("RESULT: PASS — all hard money invariants hold");
