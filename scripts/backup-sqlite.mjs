#!/usr/bin/env node
/* eslint-disable no-console -- CLI helper: stdout is its output contract */
// ═══════════════════════════════════════════════════════════════
// STANDARD — SQLite Read-Safe Backup Helper (PHASE-D3)
// Manual one-shot helper — NEVER scheduled, NEVER auto-run against
// the live dev DB by any pipeline. You invoke it deliberately.
//
// What it does (in order):
//   1. Opens the source DB and checkpoints the WAL
//      (`PRAGMA wal_checkpoint(TRUNCATE)`) so the main .db file
//      alone is a consistent snapshot (WAL shrunk to zero bytes).
//   2. Copies the DB file to the target backup dir (default ./backups)
//      with a UTC-timestamped name.
//   3. Prints the exact byte size and SHA-256 of the copy — the
//      fingerprint you verify before trusting the backup.
//
// Usage:
//   node scripts/backup-sqlite.mjs [--src <path>] [--out <dir>]
//   bun  scripts/backup-sqlite.mjs [--src <path>] [--out <dir>]
//
// Defaults: --src resolves from STANDARD_DB_PATH, then DATABASE_URL
// (file: prefix), then db/custom.db. --out defaults to ./backups.
//
// Works under both runtimes: `bun:sqlite` when running under Bun,
// `node:sqlite` (Node 22+) otherwise — only prepare().get() is used,
// the common surface of both APIs.
// ═══════════════════════════════════════════════════════════════

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// ─── CLI args ───
function parseArgs(argv) {
  const args = { src: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--src") args.src = argv[++i] ?? null;
    else if (argv[i] === "--out") args.out = argv[++i] ?? null;
  }
  return args;
}

// ─── Source resolution: flag > STANDARD_DB_PATH > DATABASE_URL(file:) > default ───
function resolveSource(cliSrc) {
  if (cliSrc) return cliSrc;
  if (process.env.STANDARD_DB_PATH) return process.env.STANDARD_DB_PATH;
  const url = process.env.DATABASE_URL ?? "";
  if (url.startsWith("file:")) return url.slice("file:".length);
  return path.join("db", "custom.db");
}

// ─── Runtime-agnostic SQLite opener (checkpoint needs a write handle) ───
async function openDatabase(file) {
  if (typeof Bun !== "undefined") {
    const { Database } = await import("bun:sqlite");
    return new Database(file); // read-write: checkpoint mutates WAL
  }
  const { DatabaseSync } = await import("node:sqlite");
  return new DatabaseSync(file);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const src = resolveSource(args.src);
  const outDir = args.out ?? "backups";

  if (!fs.existsSync(src)) {
    console.error(`backup aborted: source database not found: ${src}`);
    process.exit(1);
  }

  const absSrc = path.resolve(src);
  fs.mkdirSync(outDir, { recursive: true });

  // 1) WAL checkpoint (TRUNCATE): main file becomes self-consistent.
  const db = await openDatabase(absSrc);
  let checkpoint;
  try {
    // Returns [busy, walPages, checkpointedPages]; busy=1 means another
    // connection held the WAL — snapshot remains best-effort-consistent
    // but we surface it loudly instead of hiding it.
    checkpoint = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
  } finally {
    db.close();
  }
  const checkpointArr = Array.isArray(checkpoint) ? checkpoint : Object.values(checkpoint ?? {});
  const busy = Number(checkpointArr[0] ?? 0);

  // 2) Copy with UTC timestamp (filesystem-safe: no colons).
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(outDir, `${path.basename(absSrc)}.${stamp}.bak`);
  fs.copyFileSync(absSrc, dest);

  // 3) Fingerprint: exact bytes + SHA-256.
  const buf = fs.readFileSync(dest);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");

  console.log(`backup source : ${absSrc}`);
  console.log(`backup file   : ${dest}`);
  console.log(`wal checkpoint: busy=${busy} result=${JSON.stringify(checkpointArr)}`);
  if (busy !== 0) {
    console.warn(
      "WARNING: checkpoint reported busy=1 — another connection held the WAL; " +
        "the copy is best-effort. Re-run when the server is idle for a hard snapshot."
    );
  }
  console.log(`bytes         : ${buf.length}`);
  console.log(`sha256        : ${sha256}`);
}

main().catch((e) => {
  console.error(`backup failed: ${e?.message ?? e}`);
  process.exit(1);
});
