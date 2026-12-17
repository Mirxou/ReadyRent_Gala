// Research v8 — NEXT ADDITIONAL DEPTHS for STANDARD KYC/KYB activation.
// Saves raw web_search results as docs/production-plan/research-v8-next-depths/<key>.json
// Circles NOT covered by v5 (GitHub OSS scan) / v6 (wide-deep) / v7 (deeper circles):
//   A WebAuthn/Passkeys (AAL2) | B TOTP 2FA | C MinIO object storage
//   D OWASP ASVS/file-upload | E PoW bot-protection | F perceptual-hash dedup
//   G commercial API flow blueprints | H key custody | I KYC re-verification (تحيين policy)
import ZAI from 'z-ai-web-dev-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = join(process.cwd(), 'docs', 'production-plan', 'research-v8-next-depths');
mkdirSync(OUT_DIR, { recursive: true });

const QUERIES = [
  // A. WebAuthn / Passkeys — AAL2 phishing-resistant upgrade path
  { key: 'webauthn-simplewebauthn', query: 'SimpleWebAuthn TypeScript WebAuthn passkeys library GitHub stars' },
  { key: 'webauthn-node-integration', query: 'WebAuthn passkeys Node.js integration guide credentials create options' },
  { key: 'webauthn-nist-aal2', query: 'passkeys WebAuthn NIST AAL2 phishing resistant authentication vs TOTP' },
  // B. TOTP 2FA — software AAL2 fallback
  { key: 'totp-otpauth-npm', query: 'otpauth npm RFC 6238 TOTP two-factor library' },
  { key: 'totp-privacyidea', query: 'privacyIDEA open source self-hosted two factor authentication server' },
  { key: 'totp-nextjs-backup', query: 'TOTP 2FA Next.js implementation backup codes QR code' },
  // C. MinIO — self-hosted object storage for KYC documents (upload + versioning/تحيين)
  { key: 'minio-kyc-doc-storage', query: 'MinIO self-hosted S3 object storage document storage KYC PII' },
  { key: 'minio-presigned-upload', query: 'MinIO presigned URL browser upload Next.js integration' },
  { key: 'minio-object-versioning', query: 'MinIO S3 object versioning lifecycle document retention policy' },
  // D. OWASP ASVS + file-upload cheat sheet — verification checklist for our exact T1 gaps
  { key: 'owasp-asvs-v14', query: 'OWASP ASVS V14 architecture verification requirements file upload' },
  { key: 'owasp-file-upload-cheatsheet', query: 'OWASP file upload cheat sheet MIME type validation magic bytes' },
  { key: 'owasp-oat-bots', query: 'OWASP automated threats OAT fake account registration bots' },
  // E. Proof-of-work / privacy-friendly bot protection (18-07-compatible)
  { key: 'altcha-pow-captcha', query: 'ALTCHA proof of work captcha GDPR self-hosted open source' },
  { key: 'friendly-captcha', query: 'Friendly Captcha privacy friendly alternative reCAPTCHA self hosted' },
  { key: 'pow-antibot-signup', query: 'proof of work captcha anti bot signup registration open source 2025' },
  // F. Perceptual hash — duplicate ID document detection across accounts (fraud linkage)
  { key: 'perceptual-blockhash', query: 'image perceptual hash blockhash npm JavaScript Hamming distance' },
  { key: 'perceptual-dedup-id', query: 'perceptual hashing duplicate ID document detection fraud' },
  { key: 'perceptual-imhash', query: 'imhash image hash npm library average hash difference hash' },
  // G. Commercial KYC API flow blueprints — patterns to replicate in our queue
  { key: 'sumsub-applicant-flow', query: 'Sumsub API applicant flow level steps webhook verification' },
  { key: 'veriff-flow-webhooks', query: 'Veriff API integration session flow decision webhooks SDK' },
  { key: 'onfido-workflow-api', query: 'Onfido workflow API applicant document selfie webhooks' },
  // H. Key custody — AES-256-GCM key management at our scale
  { key: 'vault-bsl-license', query: 'HashiCorp Vault license BSL 2023 open source status' },
  { key: 'key-custody-alternatives', query: 'age encryption tool sops alternative lightweight key management' },
  { key: 'key-custody-best-practice', query: 'application data encryption key management best practices AES-256-GCM envelope' },
  // I. KYC re-verification (تحيين) policy — periodic refresh
  { key: 'kyc-periodic-refresh', query: 'KYC periodic re-verification refresh requirement banks annual policy' },
  { key: 'kyc-refresh-triggers', query: 'KYC refresh triggers event driven risk based monitoring' },
  { key: 'kyc-doc-expiry', query: 'identity document expiry date driven re-verification workflow' },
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
          purpose: 'RESEARCH v8 NEXT ADDITIONAL DEPTHS — raw input for 15-KYC-KYB-ACTIVATION.md §v8',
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
console.log(`\nDone: ${summary.filter((s) => s.results > 0).length}/${QUERIES.length} saved to research-v8-next-depths/`);
