// Research v3 — GLOBAL APPS deep-dive for STANDARD.Rent competitive matrix.
// Saves raw web_search results as docs/production-plan/research-v3/<key>.json
import ZAI from 'z-ai-web-dev-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = join(process.cwd(), 'docs', 'production-plan', 'research-v3');
mkdirSync(OUT_DIR, { recursive: true });

const QUERIES = [
  { key: 'docusign', query: 'DocuSign eSignature pricing plans features 2025' },
  { key: 'adobe-acrobat-sign', query: 'Adobe Acrobat Sign pricing plans e-signature features 2025' },
  { key: 'dropbox-sign', query: 'Dropbox Sign HelloSign pricing plans features 2025' },
  { key: 'pandadoc', query: 'PandaDoc pricing plans payments e-signature features 2025' },
  { key: 'signnow', query: 'SignNow e-signature pricing plans features 2025' },
  { key: 'airbnb', query: 'Airbnb AirCover host protection guest refund policy how it works' },
  { key: 'ebay', query: 'eBay Money Back Guarantee buyer protection how it works fees' },
  { key: 'upwork', query: 'Upwork escrow milestone payment protection how it works' },
  { key: 'zillow-rental-manager', query: 'Zillow Rental Manager payments lease builder screening features pricing' },
  { key: 'turbotenant', query: 'TurboTenant pricing rent collection tenant screening features 2025' },
  { key: 'avail', query: 'Avail landlord tenant features rent payments pricing 2025' },
  { key: 'rentspree', query: 'RentSpree rental applications leases screening pricing features' },
  { key: 'doorloop', query: 'DoorLoop property management software pricing features 2025' },
  { key: 'tenantcloud', query: 'TenantCloud pricing features rent collection landlord software' },
  { key: 'payrent', query: 'PayRent rent collection payments pricing features' },
  { key: 'stripe-connect', query: 'Stripe Connect escrow delayed payouts hold funds marketplace payments' },
  { key: 'paypal', query: 'PayPal buyer seller protection fees wallet 2025' },
  { key: 'wise', query: 'Wise multi-currency account features fees 2025' },
  { key: 'grover', query: 'Grover rental subscription electronics business model 2025' },
  { key: 'hurr', query: 'HURR fashion rental platform UK features how it works' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const zai = await ZAI.create();
const summary = [];

for (const { key, query } of QUERIES) {
  let ok = false;
  for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
    try {
      const results = await zai.functions.invoke('web_search', { query, num: 6 });
      if (!Array.isArray(results) || results.length === 0) throw new Error('empty results');
      const payload = {
        meta: {
          key,
          query,
          fetched_at: new Date().toISOString(),
          tool: 'web_search (z-ai-web-dev-sdk)',
          purpose: 'GLOBAL APPS research v3 — raw input for 13-GLOBAL-APPS-MATRIX.md',
        },
        results: results.map((r) => ({
          url: r.url,
          name: r.name,
          snippet: r.snippet,
          host_name: r.host_name,
          date: r.date,
          rank: r.rank,
        })),
      };
      writeFileSync(join(OUT_DIR, `${key}.json`), JSON.stringify(payload, null, 2));
      summary.push({ key, results: results.length, attempt });
      ok = true;
      console.log(`[ok] ${key} (${results.length} results, attempt ${attempt})`);
    } catch (e) {
      console.error(`[retry ${attempt}] ${key}: ${e.message}`);
      if (attempt < 3) await sleep(1200 * attempt);
      else {
        writeFileSync(
          join(OUT_DIR, `${key}.json`),
          JSON.stringify({ meta: { key, query, fetched_at: new Date().toISOString(), error: e.message } }, null, 2),
        );
        summary.push({ key, results: 0, error: e.message });
      }
    }
  }
  await sleep(300);
}

writeFileSync(join(OUT_DIR, '_index.json'), JSON.stringify({ generated: new Date().toISOString(), queries: QUERIES.length, summary }, null, 2));
console.log(`\nDone: ${summary.filter((s) => s.results > 0).length}/${QUERIES.length} saved to research-v3/`);
