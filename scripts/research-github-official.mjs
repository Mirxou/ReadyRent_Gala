// Research v4 — GITHUB OFFICIAL SOURCES AUDIT for STANDARD.Rent payment delegation.
// Saves raw web_search results as docs/production-plan/research-v4-github-official/<key>.json
import ZAI from 'z-ai-web-dev-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = join(process.cwd(), 'docs', 'production-plan', 'research-v4-github-official');
mkdirSync(OUT_DIR, { recursive: true });

const QUERIES = [
  // Chargily: official open-source verification
  { key: 'chargily-github-org', query: 'github.com/Chargily organization official open source repositories' },
  { key: 'chargily-pay-js-sdk', query: 'Chargily chargily-pay-js official Node SDK npm GitHub' },
  { key: 'chargily-pay-api-v2-docs', query: 'Chargily Pay API v2 documentation checkout webhooks test mode' },
  { key: 'chargily-satim-edahabia', query: 'Chargily SATIM CIB eDAHABIA payment gateway Algeria licensed PSP' },
  // eCCP / Algerie Poste: honest status verification
  { key: 'eccp-poste-api', query: 'eCCP Algerie Poste paiement electronique API developpeurs integration' },
  { key: 'baridimob-api-developers', query: 'BaridiMob Algerie Poste API integration developers paiement' },
  { key: 'poste-algerie-open-api', query: 'Algerie Poste open source GitHub API developer portal payment' },
  // Community adoption verification
  { key: 'chargily-community-adoption', query: 'Chargily Pay integration recommendation Algerian startups 2025' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const zai = await ZAI.create();
const summary = [];

for (const { key, query } of QUERIES) {
  let ok = false;
  for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
    try {
      const results = await zai.functions.invoke('web_search', { query, num: 8 });
      if (!Array.isArray(results) || results.length === 0) throw new Error('empty results');
      const payload = {
        meta: {
          key,
          query,
          fetched_at: new Date().toISOString(),
          tool: 'web_search (z-ai-web-dev-sdk)',
          purpose: 'GITHUB OFFICIAL SOURCES AUDIT — raw input for 14-PAYMENT-DELEGATION-AUDIT.md',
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
