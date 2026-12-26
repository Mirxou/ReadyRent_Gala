// F4b — تحويل prisma/seed.ts من picsum.photos إلى الصور المحلية المولّدة
// Usage: bun scripts/localize-seed-images.mjs
import fs from 'fs';

const SEED = 'prisma/seed.ts';
let src = fs.readFileSync(SEED, 'utf8');

// خريطة فئات المنتجات (للصور الثانوية b/c — أيقونة الفئة نفسها ثيم متوافق)
const prodCat = {
  1: 'cat-wedding', 2: 'cat-suits', 3: 'cat-caftan', 4: 'cat-karstass', 5: 'cat-galabiya',
  6: 'cat-caftan', 7: 'cat-occasion', 8: 'cat-suits', 9: 'cat-caftan', 10: 'cat-galabiya',
  11: 'cat-occasion', 12: 'cat-karstass',
};
const pad = (n) => String(n).padStart(2, '0');
// الباقات تستعير صورة منتجها الأبرق ضمن محتواها
const bundleImg = { 1: 'prod-01', 2: 'prod-07', 3: 'prod-09', 4: 'prod-03', 5: 'prod-06' };
const artisanCycle = ['artisan-a', 'artisan-b', 'artisan-c', 'artisan-d'];

let replaced = { cat: 0, vendor: 0, prodA: 0, prodBC: 0, artisan: 0, bundle: 0 };

src = src.replace(/https:\/\/picsum\.photos\/seed\/cat-([a-z]+)\/100\/100/g, (_, s) => {
  replaced.cat++; return `/images/seed/categories/cat-${s}.png`;
});
src = src.replace(/https:\/\/picsum\.photos\/seed\/vendor(\d+)\/200\/200/g, (_, n) => {
  replaced.vendor++; return `/images/seed/vendors/vendor${n}.png`;
});
src = src.replace(/https:\/\/picsum\.photos\/seed\/product(\d+)a\/600\/800/g, (_, n) => {
  replaced.prodA++; return `/images/seed/products/prod-${pad(+n)}.png`;
});
src = src.replace(/https:\/\/picsum\.photos\/seed\/product(\d+)([bc])\/600\/800/g, (_, n) => {
  replaced.prodBC++; return `/images/seed/categories/${prodCat[+n] || 'cat-occasion'}.png`;
});
src = src.replace(/https:\/\/picsum\.photos\/seed\/artisan(\d+)\/200\/200/g, (_, n) => {
  replaced.artisan++; return `/images/seed/artisans/${artisanCycle[(+n - 1) % 4]}.png`;
});
src = src.replace(/https:\/\/picsum\.photos\/seed\/bundle(\d+)\/600\/400/g, (_, n) => {
  replaced.bundle++; return `/images/seed/products/${bundleImg[+n]}.png`;
});

fs.writeFileSync(SEED, src);
const remaining = (src.match(/picsum\.photos/g) || []).length;
console.log('Replaced:', JSON.stringify(replaced), '| remaining picsum refs:', remaining);
if (remaining > 0) process.exit(1);
