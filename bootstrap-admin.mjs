// ═══════════════════════════════════════════════════════════════
// STANDARD — first-admin bootstrap (P0-1/P0-3)
// The old release shipped db/custom.db with a live admin account and
// 8 accounts accepting "password123". New rule: a fresh production DB
// contains ZERO users; the first admin is created ONLY from explicit
// environment variables, and only when no admin exists yet.
// ═══════════════════════════════════════════════════════════════
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

async function main() {
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || "";

  if (!email || !password) {
    console.error("[bootstrap-admin] BOOTSTRAP_ADMIN_EMAIL/PASSWORD not set — skipping");
    return;
  }
  if (password.length < 8) {
    console.error("[bootstrap-admin] BOOTSTRAP_ADMIN_PASSWORD must be >= 8 chars — skipping");
    return;
  }

  const adminCount = await db.user.count({ where: { role: "admin" } });
  if (adminCount > 0) {
    console.error(`[bootstrap-admin] ${adminCount} admin(s) already exist — skipping`);
    return;
  }

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    // account exists (e.g. customer) — elevate it rather than fail
    await db.user.update({
      where: { email },
      data: { role: "admin", passwordHash: bcrypt.hashSync(password, 10), isVerified: true },
    });
    console.error(`[bootstrap-admin] elevated existing account to admin: ${email}`);
    return;
  }

  await db.user.create({
    data: {
      email,
      passwordHash: bcrypt.hashSync(password, 10),
      role: "admin",
      isVerified: true,
    },
  });
  console.error(`[bootstrap-admin] created first admin: ${email}`);
}

main()
  .catch((e) => {
    console.error("[bootstrap-admin] error:", e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
