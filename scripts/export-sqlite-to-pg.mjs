#!/usr/bin/env bun
// ═══════════════════════════════════════════════════════════════
// STANDARD — SQLite → PostgreSQL transfer + parity (Phase L, RUNBOOK §5)
//
// خط أنابيب واحد idempotent:
//   dump   : قراءة كل النماذج من SQLite (عميل schema.prisma) → JSON
//            في backups/ مع SHA-256.
//   load   : (عملية فرعية جديدة بعد توليد عميل PG) مسح PG بترتيب
//            FK معكوس ثم createMany دفعات بترتيب FK صحيح — مع
//            الحفظ الحرفي للمعرّفات والتواريخ والأرصدة، وتحويل
//            أعمدة المال الـ24 إلى BigInt حصراً على حدود الكتابة.
//   verify : مقارنة عدد الصفوف + مجموع المال لكل حقل مال بين الـ
//            dump وPG — جدول تكافؤ، فشل أي صف ≠ فشل الأمر كاملاً.
//
// ترتيب الإدراج يُشتق آلياً من prisma/pg-migrations/0_init_pg/migration.sql
// (حواف FK → topological sort) فلا قائمة يدوية تتقادم مع المخطط،
// وأنواع الحقول تؤخذ من DMMF العميل المولَّد نفسه (لا تخمين Regex
// للتواريخ). أي دورة FK تُرفض بأسماء الجداول بدل الكتابة الفاسدة.
//
// استخدام:
//   bun scripts/export-sqlite-to-pg.mjs                  # المسار الكامل
//   bun scripts/export-sqlite-to-pg.mjs --phase dump|load|verify
//   PG_URL="postgresql://..." bun scripts/export-sqlite-to-pg.mjs
// ═══════════════════════════════════════════════════════════════
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const ROOT = process.cwd();
const PG_SCHEMA = "prisma/schema.postgresql.prisma";
const SQLITE_SCHEMA = "prisma/schema.prisma";
const BASELINE_SQL = "prisma/pg-migrations/0_init_pg/migration.sql";
const PG_URL = process.env.PG_URL ?? "postgresql://readyrent@127.0.0.1:5544/readyrent?schema=public";
const BATCH = 300;

// ── أعمدة المال الـ24 / النماذج الـ20 (المصدر الرسمي: رأس الشقيق) ──
const MONEY_FIELDS = {
  User: ["walletBalance"],
  Product: ["pricePerDay", "depositAmount"],
  Bundle: ["totalPrice"],
  Booking: ["totalPrice", "cyclePrice"],
  CartItem: ["pricePerDay"],
  WaitlistItem: ["pricePerDay"],
  Dispute: ["claimedAmount"],
  Payment: ["amount"],
  Transaction: ["amount"],
  LedgerEntry: ["amount", "balanceAfter"],
  RefundRecord: ["amount"],
  PayoutRecord: ["amount"],
  PayoutRequest: ["amount"],
  WithdrawRequest: ["amount"],
  PlatformRevenue: ["amount"],
  SubscriptionPlan: ["price"],
  UserSubscription: ["amount"],
  InsurancePlan: ["price"],
  InsuranceClaim: ["claimedAmount", "approvedAmount"],
  DeliveryZone: ["deliveryFee"],
};

// ── استخراج (model → table) من الشقيق ──
function parseModels() {
  const schema = readFileSync(path.join(ROOT, PG_SCHEMA), "utf8");
  const out = [];
  const re = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
  let m;
  while ((m = re.exec(schema))) {
    const model = m[1];
    const body = m[2];
    const mapMatch = body.match(/@@map\("([^"]+)"\)/);
    out.push({ model, table: mapMatch ? mapMatch[1] : model });
  }
  if (out.length !== 44) {
    throw new Error(`EXPECTED 44 models, parsed ${out.length} — schema drifted, refusing`);
  }
  return out;
}

// ── حواف FK من SQL خط الأساس → ترتيب إدراج topological ──
function insertionOrder(tables) {
  const sql = readFileSync(path.join(ROOT, BASELINE_SQL), "utf8");
  const edges = []; // child → parent
  const fkRe = /ALTER TABLE "(\w+)"[\s\S]*?REFERENCES "(\w+)"/g;
  let f;
  while ((f = fkRe.exec(sql))) {
    const [child, parent] = [f[1], f[2]];
    if (child !== parent) edges.push([child, parent]);
  }
  const tableSet = new Set(tables);
  const deps = new Map(tables.map((t) => [t, new Set()]));
  for (const [child, parent] of edges) {
    if (tableSet.has(parent)) deps.get(child).add(parent);
  }
  const order = [];
  const remaining = new Set(tables);
  while (remaining.size) {
    const ready = tables.filter((t) => {
      if (!remaining.has(t)) return false;
      for (const d of deps.get(t)) if (remaining.has(d)) return false;
      return true;
    });
    if (!ready.length) {
      throw new Error(`FK CYCLE among: ${[...remaining].join(", ")} — aborting (no partial write)`);
    }
    for (const t of ready) {
      order.push(t);
      remaining.delete(t);
    }
  }
  return order;
}

function generateClient(schema) {
  const r = spawnSync("bunx", ["prisma", "generate", "--schema", schema], {
    cwd: ROOT,
    stdio: "pipe",
    encoding: "utf8",
  });
  if (r.status !== 0) {
    throw new Error(`prisma generate (${schema}) failed:\n${r.stdout}\n${r.stderr}`);
  }
}

// ── المرحلة 1: dump من SQLite ──
function phaseDump() {
  generateClient(SQLITE_SCHEMA);
  // عملية نظيفة: العميل المولَّد للتو يُحمَّل في العملية الفرعية نفسها
  // لأننا نفذنا dump داخل هذه العملية بعد التوليد (bun يقرأ العميل عند الاستيراد).
  return import("@prisma/client").then(async ({ PrismaClient }) => {
    const db = new PrismaClient();
    const models = parseModels();
    const dump = {};
    const stats = {};
    for (const { model } of models) {
      const rows = await db[model].findMany({});
      dump[model] = rows;
      stats[model] = rows.length;
    }
    await db.$disconnect();
    mkdirSync("backups", { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = `backups/sqlite-dump-${stamp}.json`;
    const json = JSON.stringify(dump);
    writeFileSync(file, json);
    const sha = createHash("sha256").update(json).digest("hex");
    console.log(`[dump] rows:`, Object.entries(stats).map(([k, v]) => `${k}=${v}`).join(" "));
    console.log(`[dump] file=${file} bytes=${json.length} sha256=${sha}`);
    writeFileSync("backups/sqlite-dump-LATEST.json", JSON.stringify({ file, sha, stats }, null, 2));
    return file;
  });
}

function phaseLoadChild() {
  return import("@prisma/client").then(async ({ Prisma, PrismaClient }) => {
    const pointer = JSON.parse(readFileSync("backups/sqlite-dump-LATEST.json", "utf8"));
    const dump = JSON.parse(readFileSync(pointer.file, "utf8"));
    const models = parseModels();
    const order = insertionOrder(models.map((m) => m.table));
    const tableToModel = Object.fromEntries(models.map((m) => [m.table, m.model]));
    const dmmfModels = Object.fromEntries(
      Prisma.dmmf.datamodel.models.map((mm) => [
        mm.name,
        Object.fromEntries(mm.fields.map((f) => [f.name, f.type])),
      ])
    );
    const db = new PrismaClient();

    // مسح بترتيب FK معكوس (idempotent — تعيد التشغيل تُنتج الحالة نفسها)
    for (let i = order.length - 1; i >= 0; i--) {
      const model = tableToModel[order[i]];
      await db[model].deleteMany({});
    }

    // إدراج بالترتيب الطوبولوجي + تحويل الأنواع من DMMF
    for (const table of order) {
      const model = tableToModel[table];
      const fieldTypes = dmmfModels[model];
      const rows = dump[model] ?? [];
      for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH).map((row) => {
          const out = {};
          for (const [k, v] of Object.entries(row)) {
            const t = fieldTypes[k];
            if (v === null || v === undefined) {
              out[k] = v === undefined ? undefined : null;
            } else if (t === "DateTime") {
              out[k] = new Date(v);
            } else if (t === "BigInt") {
              out[k] = BigInt(typeof v === "number" ? v : Number(v));
            } else {
              out[k] = v;
            }
          }
          return out;
        });
        await db[model].createMany({ data: batch });
      }
      if (rows.length) console.log(`[load] ${model}: ${rows.length} rows`);
    }
    await db.$disconnect();
    console.log("[load] DONE — PG populated with preserved IDs/timestamps/balances");
  });
}

function phaseVerifyChild() {
  return import("@prisma/client").then(async ({ PrismaClient }) => {
    const pointer = JSON.parse(readFileSync("backups/sqlite-dump-LATEST.json", "utf8"));
    const dump = JSON.parse(readFileSync(pointer.file, "utf8"));
    const models = parseModels();
    const db = new PrismaClient();
    let failures = 0;
    const rowsOut = [];
    console.log(
      "table".padEnd(24),
      "rows(sqlite)".padEnd(13),
      "rows(pg)".padEnd(9),
      "money fields parity"
    );
    for (const { model } of models) {
      const pgCount = await db[model].count();
      const srcRows = dump[model] ?? [];
      const moneyFields = MONEY_FIELDS[model] ?? [];
      const details = [];
      for (const f of moneyFields) {
        const srcSum = srcRows.reduce((s, r) => s + (r[f] ?? 0), 0);
        const agg = await db[model].aggregate({ _sum: { [f]: true } });
        const pgSum = Number(agg._sum[f] ?? 0);
        const ok = srcSum === pgSum;
        details.push(`${f}:${srcSum}=${pgSum}${ok ? "" : " MISMATCH"}`);
        if (!ok) failures++;
      }
      const countOk = srcRows.length === pgCount;
      if (!countOk) failures++;
      console.log(
        model.padEnd(24),
        String(srcRows.length).padEnd(13),
        String(pgCount).padEnd(9),
        details.length ? details.join(" | ") : "—"
      );
      rowsOut.push({ model, sqlite: srcRows.length, pg: pgCount, ok: countOk });
    }
    await db.$disconnect();
    console.log(failures === 0 ? "[verify] PARITY OK — all counts & money sums match" : `[verify] FAILURES: ${failures}`);
    process.exitCode = failures === 0 ? 0 : 1;
  });
}

// ── التنسيق العام ──
const phase = process.argv.includes("--phase") ? process.argv[process.argv.indexOf("--phase") + 1] : "all";

async function runPhase(name) {
  switch (name) {
    case "dump":
      return phaseDump();
    case "load":
      return phaseLoadChild();
    case "verify":
      return phaseVerifyChild();
    default:
      throw new Error(`unknown phase ${name}`);
  }
}

if (!existsSync("backups")) mkdirSync("backups");

if (phase === "all") {
  // 1) dump بالعميل SQLite
  await runPhase("dump");
  // 2) توليد عميل PG ثم load في عملية فرعية (لتحميل العميل الجديد نظيفاً)
  generateClient(PG_SCHEMA);
  const loadEnv = { ...process.env, DATABASE_URL: PG_URL };
  const r1 = spawnSync("bun", [import.meta.filename, "--phase", "load"], {
    cwd: ROOT, stdio: "inherit", env: loadEnv,
  });
  if (r1.status !== 0) {
    console.error("[pipeline] load FAILED — restoring SQLite client");
    generateClient(SQLITE_SCHEMA);
    process.exit(1);
  }
  // 3) verify بالعميل PG نفسه
  const r2 = spawnSync("bun", [import.meta.filename, "--phase", "verify"], {
    cwd: ROOT, stdio: "inherit", env: loadEnv,
  });
  const verifyOk = r2.status === 0;
  // 4) استعادة عميل SQLite — بيئة التطوير/CI لا تتغير إطلاقاً
  generateClient(SQLITE_SCHEMA);
  console.log("[pipeline] SQLite client restored — dev/CI state intact");
  if (!verifyOk) process.exit(1);
} else {
  await runPhase(phase);
}
