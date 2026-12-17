// scripts/orphan-audit.mjs — تدقيق اتصال الملفات (import-graph connectivity audit)
// يبني رسم استيراد من نقاط الدخول الحقيقية ثم يُظهر الملفات غير المربوطة (اليتيمة).
// الاستخدام: bun scripts/orphan-audit.mjs
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const SRC = join(ROOT, "src");

function walk(dir, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js|cjs)$/.test(ent.name)) out.push(p);
  }
  return out;
}

const srcFiles = walk(SRC);
// ملفات خارج src/ مشاركة في الإقلاع/الاختبار — تُدرج في الرسم نفسه
const EXTRA_FILES = ["instrumentation.ts", "prisma/seed.ts"]
  .map((x) => join(ROOT, x))
  .filter((p) => existsSync(p));
const allFiles = [...srcFiles, ...EXTRA_FILES];
const fileSet = new Set(allFiles);

// ── نقاط الدخول: Next.js App Router يُشغّل هذه الملفات بالاصطلاح ──
const ENTRY_PATTERNS = [
  /(^|[\\/])page\.tsx?$/,
  /(^|[\\/])layout\.tsx?$/,
  /(^|[\\/])route\.ts$/,
  /(^|[\\/])template\.tsx?$/,
  /(^|[\\/])error\.tsx?$/,
  /(^|[\\/])not-found\.tsx?$/,
  /(^|[\\/])loading\.tsx?$/,
  /(^|[\\/])global-error\.tsx?$/,
];
const entries = srcFiles.filter((p) => ENTRY_PATTERNS.some((re) => re.test(p)));
// middleware + instrumentation + seed — نقاط دخول حقيقية
for (const extra of ["src/middleware.ts", ...EXTRA_FILES]) {
  const p = extra.startsWith("/") ? extra : join(ROOT, extra);
  if (existsSync(p)) entries.push(p);
}

// ── حلّ محددات الاستيراد إلى ملفات فعلية ──
const EXTS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx"];
function resolveSpec(spec, fromFile) {
  let base = null;
  if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
  else if (spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("/"))
    base = spec.startsWith("/") ? join(SRC, spec.slice(1)) : resolve(dirname(fromFile), spec);
  else return null; // حزمة npm
  // دعم لاحقة .js بأسلوب NodeNext (استيراد .js يقع على .ts)
  const candidates = [base];
  if (/\.(js|jsx|mjs|cjs)$/.test(base)) candidates.unshift(base.replace(/\.(js|jsx|mjs|cjs)$/, ""));
  for (const b of candidates)
    for (const ext of EXTS) {
      const cand = b + ext;
      if (fileSet.has(cand)) return cand;
    }
  return null;
}

const importRE = /(?:import|export)\s[^"'`]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|require\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;

const graph = new Map(); // file -> Set(imported files)
for (const f of allFiles) {
  const code = readFileSync(f, "utf8");
  const deps = new Set();
  let m;
  importRE.lastIndex = 0;
  while ((m = importRE.exec(code))) {
    const spec = m[1] || m[2] || m[3] || m[4];
    if (!spec) continue;
    const resolved = resolveSpec(spec, f);
    if (resolved) deps.add(resolved);
  }
  graph.set(f, deps);
}

// ── BFS من نقاط الدخول ──
const reached = new Set();
const queue = [...entries];
while (queue.length) {
  const f = queue.pop();
  if (reached.has(f)) continue;
  reached.add(f);
  for (const d of graph.get(f) || []) if (!reached.has(d)) queue.push(d);
}

const orphans = srcFiles.filter((f) => !reached.has(f)).sort();

console.log("== نقاط الدخول =", entries.length);
console.log("== ملفات src =", srcFiles.length, "| مُتاصلة =", reached.size, "| يتيمة =", orphans.length);
console.log("\n── الملفات اليتيمة (لا مسار استيراد من أي نقطة دخول) ──");
for (const o of orphans) console.log("  " + relative(ROOT, o));

// ── تدقيق إضافي: أصول public المُشار إليها في الكود ──
console.log("\n── أصول عامة يُشار إليها؟ ──");
const codeAll = srcFiles.map((f) => ({ f, code: readFileSync(f, "utf8") }));
for (const asset of ["manifesto", "sovereign_intel", "placeholder-product", "sw.js", "videos", "reports"]) {
  const users = codeAll.filter(({ code }) => code.includes(asset)).map(({ f }) => relative(ROOT, f));
  console.log(`  ${asset}: ${users.length ? users.join(", ") : "غير مُشار إليه في src"}`);
}
