/**
 * link-vendor.ts — ربط حساب البائع/الكاشير بمتجر دار القصر للأزياء.
 * سكربت لمرة واحدة (idempotent): ينشئ vendor@standard.dz إن لم يكن موجوداً،
 * يضبط دوره إلى vendor، ثم يربطه بحقل userId في سجل المتجر — وهو الربط الذي
 * تعتمد عليه لوحة البائع (/api/vendors/dashboard → db.vendor.findFirst({userId})).
 *
 * Run: cd /home/z/my-project && bun scripts/link-vendor.ts
 */

import bcrypt from "bcryptjs";
import { db } from "../src/lib/db";

async function main() {
  const email = "vendor@standard.dz";

  let user = await db.user.findUnique({ where: { email } });
  if (!user) {
    user = await db.user.create({
      data: {
        email,
        username: "بائع_دار_القصر",
        passwordHash: bcrypt.hashSync("vendor123", 10),
        firstName: "بائع",
        lastName: "دار القصر",
        phone: "0770 456 789",
        role: "vendor",
        trustScore: 96,
        walletBalance: 250000,
        isVerified: true,
      },
    });
    console.log("✓ أُنشئ حساب البائع: vendor@standard.dz (كلمة المرور: vendor123)");
  } else if (user.role !== "vendor") {
    user = await db.user.update({
      where: { id: user.id },
      data: { role: "vendor", isVerified: true },
    });
    console.log("✓ حُدّث دور الحساب الموجود إلى vendor");
  } else {
    console.log("✓ حساب البائع موجود أصلاً");
  }

  const store = await db.vendor.findFirst({
    where: { nameAr: "دار القصر للأزياء" },
  });
  if (!store) {
    throw new Error("متجر «دار القصر للأزياء» غير موجود — شغّل prisma db seed أولاً");
  }

  await db.vendor.update({ where: { id: store.id }, data: { userId: user.id } });
  console.log(`✓ رُبط الحساب بمتجر: ${store.nameAr} (${store.id})`);
  console.log("→ يمكن الآن الدخول بلوحة البائع/الكاشير عبر vendor@standard.dz");
}

main()
  .catch((err) => {
    console.error("❌ link-vendor.ts failed:", err);
    process.exitCode = 1;
  })
  .finally(() => {
    db.$disconnect().catch(() => {});
  });
