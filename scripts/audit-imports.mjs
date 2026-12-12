// v2: proper dir→index resolution + BFS closure + missing-report
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";

const ROOT = "/home/z/my-project";
const SKIP = new Set(["_legacy_app", "node_modules", ".next", "dist", "build", "cache", "upload", "download", "public", "db", "prisma", "docs", "tool-results", "agent-ctx", "skills"]);
const SEED_SCAN_DIRS = ["src", "scripts", "mini-services", "e2e", "examples"];

function walk(dir, out = []) {
  let entries;
  try { entries = readdirSync(dir); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { if (SKIP.has(e) || e.startsWith(".")) continue; walk(p, out); }
    else if (/\.(ts|tsx|mts|js|jsx|mjs)$/.test(e) && !e.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const EXTS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts"];
function tryPath(p) {
  if (!existsSync(p)) return null;
  try { if (statSync(p).isDirectory()) {
    for (const idx of ["index.ts", "index.tsx", "index.js"]) { const c = join(p, idx); if (existsSync(c)) return c; }
    return null; // dir without index
  } } catch { return null; }
  return p;
}
function resolveSpec(spec, fromDir) {
  if (spec.startsWith("@/")) {
    const rel = spec.slice(2);
    for (const ext of EXTS) { const f = tryPath(join(ROOT, "src", rel + ext)); if (f) return { loc: "src", file: f }; }
    for (const ext of EXTS) { const f = tryPath(join(ROOT, rel + ext)); if (f) return { loc: "top", file: f }; }
    // json data import
    if (existsSync(join(ROOT, "src", rel + ".json"))) return { loc: "src", file: join(ROOT, "src", rel + ".json") };
    if (existsSync(join(ROOT, rel + ".json"))) return { loc: "top", file: join(ROOT, rel + ".json") };
    return { loc: "missing", spec };
  }
  if (spec.startsWith(".")) {
    const base = resolve(fromDir, spec);
    for (const ext of EXTS) { const f = tryPath(base + ext); if (f) return { loc: "top", file: f }; }
    if (existsSync(base + ".json")) return { loc: "top", file: base + ".json" };
    return { loc: "missing", spec };
  }
  return { loc: "pkg", spec };
}

const IMPORT_RE = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'`]([^"'`]+)["'`]/g;
function extractSpecs(code) {
  const specs = new Set(); let m;
  while ((m = IMPORT_RE.exec(code))) { const s = m[1]; if (s.startsWith("@/") || s.startsWith(".")) specs.add(s); }
  return specs;
}

const seedFiles = [];
for (const d of SEED_SCAN_DIRS) seedFiles.push(...walk(join(ROOT, d)));
for (const f of ["instrumentation.ts", "proxy.ts", "seed-content.ts", "sentry.client.config.ts", "sentry.server.config.ts", "next.config.ts"]) {
  const p = join(ROOT, f); if (existsSync(p)) seedFiles.push(p);
}

const live = new Set(), missing = new Set(), queue = [...seedFiles], scanned = new Set();
while (queue.length) {
  const f = queue.pop();
  if (scanned.has(f)) continue;
  scanned.add(f);
  let code;
  try { code = readFileSync(f, "utf8"); } catch { continue; }
  for (const spec of extractSpecs(code)) {
    const r = resolveSpec(spec, dirname(f));
    if (r.loc === "top") { if (!live.has(r.file)) { live.add(r.file); queue.push(r.file); } }
    else if (r.loc === "src") { if (!scanned.has(r.file)) queue.push(r.file); }
    else if (r.loc === "missing") { missing.add(`${f.replace(ROOT + "/", "")} -> ${spec}`); }
  }
}

const topLive = [...live].filter((f) => !f.startsWith(join(ROOT, "src") + "/"));
console.log("=== LIVE top-level closure (" + topLive.length + " files) ===");
for (const f of topLive.sort()) console.log(f.replace(ROOT + "/", ""));
console.log("");
console.log("=== MISSING imports (" + missing.size + ") ===");
for (const m of [...missing].sort()) console.log(m);
