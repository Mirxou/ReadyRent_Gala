// ═══════════════════════════════════════════════════════════════
// B1 (Phase B) — ثابت مصدر واحد للمال (فحص سكوني سريع، بلا DB):
// صفر كتابات رصيد خام (walletBalance: { increment|decrement }) خارج
// سدّ post-money-event.ts — أي تجاوز مستقبلي (حتى "التجاوز الإداري")
// يجب أن يمر عبر السدّ أو يوثَّق صراحةً هنا مع مبرر.
// يُشغَّل في CI داخل job lint-type-build (بلا خادم ولا قاعدة).
// ═══════════════════════════════════════════════════════════════
import { describe, test, expect } from "bun:test";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const SEAM = "src/lib/money/post-money-event.ts";
const RAW_WRITE = /walletBalance\s*:\s*\{\s*(?:increment|decrement)/;

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let stat;
    try {
      stat = statSync(p);
    } catch {
      continue;
    }
    if (stat.isDirectory()) collectTsFiles(p, out);
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("money invariant — single source of balance truth", () => {
  test("zero raw walletBalance writes outside post-money-event.ts", () => {
    const offenders = collectTsFiles("src")
      .filter((f) => f.replaceAll("\\", "/") !== SEAM)
      .filter((f) => RAW_WRITE.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  test("the seam itself still owns the only increment/decrement balance ops", () => {
    const seam = readFileSync(SEAM, "utf8");
    // السدّ يكتب الحركتين في تعبير شرطي واحد: { increment: event.amount } / { decrement: ... }
    const seamOps =
      seam.match(/\{\s*(?:increment|decrement):\s*event\.amount\s*\}/g) ?? [];
    expect(seamOps.length).toBe(2); // credit + debit
  });
});
