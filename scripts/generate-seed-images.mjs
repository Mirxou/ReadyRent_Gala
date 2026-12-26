// F4 — توليد الصور المحلية بدل picsum.photos (توطين صور الكتالوج)
// Usage: bun scripts/generate-seed-images.mjs
// Writes PNGs to public/images/seed/{categories,vendors,products,artisans}/
import ZAI from 'z-ai-web-dev-sdk';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dir, '..');
const OUT = path.join(ROOT, 'public', 'images', 'seed');
const STATE = path.join(OUT, '_state.json');

const dirs = ['categories', 'vendors', 'products', 'artisans'];
for (const d of dirs) fs.mkdirSync(path.join(OUT, d), { recursive: true });

// ——— التعريفات (مطابقة لأسماء prisma/seed.ts) ———
const CATEGORIES = [
  ['cat-wedding', 'Luxury white wedding dress on mannequin, bridal boutique display, soft studio lighting, elegant ivory fabric with subtle gold embroidery, professional fashion catalog photography, high quality, detailed'],
  ['cat-suits', 'Elegant black formal tuxedo suit on mannequin, tailored menswear boutique display, studio lighting, professional fashion catalog photography, high quality, detailed'],
  ['cat-caftan', 'Luxurious traditional Algerian caftan with rich gold embroidery, on mannequin, warm studio lighting, ornate traditional patterns, professional fashion catalog photography, high quality, detailed'],
  ['cat-karstass', 'Traditional Algerian Karstassiya blouse with delicate hand embroidery, on mannequin, soft studio lighting, fine traditional needlework details, professional fashion catalog photography, high quality, detailed'],
  ['cat-galabiya', 'Elegant luxury galabiya gown with silk and gold thread embroidery, on mannequin, warm studio lighting, refined traditional Algerian design, professional fashion catalog photography, high quality, detailed'],
  ['cat-occasion', 'Glamorous evening gown in soft rose color on mannequin, upscale boutique display, dramatic studio lighting, professional fashion catalog photography, high quality, detailed'],
];

const VENDORS = [
  ['vendor1', 'Elegant fashion house storefront emblem, luxurious traditional Algerian bridal fashion boutique, gold and cream color palette, luxury brand identity photography, ornate doorway with couture gowns visible, high quality'],
  ['vendor2', 'Chic fashion boutique storefront in historic casbah architecture, white and blue Mediterranean style, elegant gowns display window, luxury brand identity photography, high quality'],
  ['vendor3', 'Traditional heritage fashion atelier storefront, Tlemcen artisan style, warm terracotta tones with traditional embroidery patterns on display, luxury brand identity photography, high quality'],
  ['vendor4', 'Modern elegant fashion gallery storefront, minimalist design with warm lighting, evening wear display, luxury brand identity photography, high quality'],
  ['vendor5', 'Bridal studio storefront, romantic soft pink and white palette, wedding dress display window with veils, luxury brand identity photography, high quality'],
  ['vendor6', 'Fashion gallery storefront in modern shopping district, glass facade with curated gowns display, neutral elegant tones, luxury brand identity photography, high quality'],
];

const PRODUCTS = [
  ['prod-01', 'Princess wedding dress with imperial design and hand-embroidered golden edges, on mannequin, cathedral lace details, ivory silk, bridal studio photography, high quality, detailed'],
  ['prod-02', 'Classic black formal tuxedo with satin lapels, on mannequin, crisp white shirt and bow tie, tailored menswear photography, studio lighting, high quality, detailed'],
  ['prod-03', 'Royal Algerian caftan embroidered with pure gold threads, deep emerald velvet base, on mannequin, ornate traditional patterns, luxury fashion photography, high quality, detailed'],
  ['prod-04', 'Elegant Algerian Karstassiya blouse with delicate hand embroidery, cream fabric with silver thread details, on mannequin, refined traditional needlework, luxury fashion photography, high quality, detailed'],
  ['prod-05', 'Luxury galabiya embroidered with silk and gold threads, pearl white fabric, on mannequin, flowing elegant silhouette, luxury fashion photography, high quality, detailed'],
  ['prod-06', 'Bridal caftan in rare sapphire blue with crystal embellishments, on mannequin, elegant traditional cut, luxury bridal fashion photography, high quality, detailed'],
  ['prod-07', 'Elegant rose pink evening gown with flowing chiffon, on mannequin, draped elegant silhouette, soft studio lighting, luxury fashion photography, high quality, detailed'],
  ['prod-08', 'Ivory wedding suit for men with subtle damask pattern, on mannequin, matching vest and tie, tailored menswear photography, high quality, detailed'],
  ['prod-09', 'Traditional Algerian red caftan with rich burgundy velvet and gold trim, on mannequin, classic traditional cut, luxury fashion photography, high quality, detailed'],
  ['prod-10', 'Royal white galabiya gown with silver embroidery, pure white fabric, on mannequin, regal elegant silhouette, luxury fashion photography, high quality, detailed'],
  ['prod-11', 'Elegant black lace evening dress with delicate floral lace overlay, on mannequin, sophisticated silhouette, luxury fashion photography, high quality, detailed'],
  ['prod-12', 'Algerian Karstassiya with gold thread embroidery, ivory silk base, intricate traditional motifs, on mannequin, luxury fashion photography, high quality, detailed'],
  ['prod-13', 'Modern Algerian contemporary suit with traditional embroidery accents, charcoal fabric, on mannequin, modern tailored cut, menswear photography, high quality, detailed'],
  ['prod-14', 'Navy blue formal suit with peak lapels, on mannequin, classic tailored fit, menswear photography, studio lighting, high quality, detailed'],
  ['prod-15', 'Bridal caftan in soft rose pink with pearl and sequin details, on mannequin, romantic traditional cut, luxury bridal photography, high quality, detailed'],
  ['prod-16', 'Traditional green caftan with olive green velvet and gold embroidery, on mannequin, classic Algerian cut, luxury fashion photography, high quality, detailed'],
  ['prod-17', 'Short Moroccan-style galabiya with geometric embroidery, turquoise accents on cream fabric, on mannequin, modern traditional cut, fashion photography, high quality, detailed'],
  ['prod-18', 'Silver evening gown with metallic sheen and crystal details, on mannequin, elegant mermaid silhouette, dramatic studio lighting, luxury fashion photography, high quality, detailed'],
  ['prod-19', 'Short gray tailored suit with modern slim cut, on mannequin, contemporary menswear photography, studio lighting, high quality, detailed'],
  ['prod-20', 'Beige Tlemcen caftan with delicate traditional Tlemcenian embroidery, warm neutral tones, on mannequin, luxury fashion photography, high quality, detailed'],
];

const ARTISANS = [
  ['artisan-a', 'Close-up of skilled hands embroidering gold thread on luxurious caftan fabric, traditional Algerian needlework, warm workshop lighting, artisan craft photography, high quality, detailed'],
  ['artisan-b', 'Traditional tailor workshop with sewing tools and fine fabrics, measuring tape and scissors on elegant cloth, warm ambient lighting, artisan craft photography, high quality, detailed'],
  ['artisan-c', 'Bridal accessories atelier display with tiaras, belts and traditional jewelry on velvet stands, warm elegant lighting, artisan craft photography, high quality, detailed'],
  ['artisan-d', 'Natural fabric dyeing workshop with bowls of plant-based dyes and colorful textiles drying, warm artisan studio, craft photography, high quality, detailed'],
];

const JOBS = [
  ...CATEGORIES.map(([name, prompt]) => ({ dir: 'categories', name, prompt, size: '1024x1024' })),
  ...VENDORS.map(([name, prompt]) => ({ dir: 'vendors', name, prompt, size: '1024x1024' })),
  ...PRODUCTS.map(([name, prompt]) => ({ dir: 'products', name, prompt, size: '864x1152' })),
  ...ARTISANS.map(([name, prompt]) => ({ dir: 'artisans', name, prompt, size: '1024x1024' })),
];

// ——— حالة الاستئناف ———
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { done: {}, failed: {} };
const zai = await ZAI.create();

for (const job of JOBS) {
  const outPath = path.join(OUT, job.dir, `${job.name}.png`);
  if (fs.existsSync(outPath) && state.done[job.name]) continue;
  let ok = false, lastErr = '';
  for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
    try {
      const res = await zai.images.generations.create({ prompt: job.prompt, size: job.size });
      const b64 = res?.data?.[0]?.base64;
      if (!b64) throw new Error('empty base64');
      const buf = Buffer.from(b64, 'base64');
      if (buf.length < 10_000) throw new Error(`suspiciously small (${buf.length}B)`);
      fs.writeFileSync(outPath, buf);
      ok = true;
      state.done[job.name] = { dir: job.dir, bytes: buf.length };
      console.log(`OK ${job.dir}/${job.name}.png (${buf.length}B)`);
    } catch (e) {
      lastErr = e?.message || String(e);
      console.error(`FAIL ${job.name} attempt ${attempt}: ${lastErr}`);
      await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
  if (!ok) state.failed[job.name] = lastErr;
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
}

const total = JOBS.length, done = Object.keys(state.done).length;
console.log(`\nDONE ${done}/${total}. Failed: ${JSON.stringify(state.failed)}`);
process.exit(Object.keys(state.failed).length ? 1 : 0);
