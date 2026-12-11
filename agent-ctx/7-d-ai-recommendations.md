# Task 7-d: AI Product Recommendations (port to ACTIVE app)

Agent: 7-d — AI Product Recommendations. Donor: `_legacy_app/api/products/[id]/recommendations/route.ts` (READ only — the donor was purely category-based, NO LLM; `_legacy_app/components/product-recommendations.tsx` does not exist on disk, only referenced by `_legacy_app/products/[id]/page.tsx`).

## Files Created
- `src/app/api/products/[id]/recommendations/route.ts` — GET public endpoint (Next.js 16 App Router, `params: Promise<{ id: string }>`).

## Files Modified
- `src/views/product-dialog.tsx` — added «توصيات ذكية» section (lazy-fetch + compact horizontal cards). 748 → 827 lines.

## LLM Skill usage (z-ai-web-dev-sdk — backend ONLY)
- First action per instructions: invoked Skill "LLM" and followed its SKILL.md (exact import + API).
- `import ZAI from "z-ai-web-dev-sdk"` in the server route only (same pattern as existing `src/app/api/oracle/route.ts`).
- Call: `const zai = await ZAI.create(); const completion = await zai.chat.completions.create({ messages: [{ role: "assistant", content: <system-ish prompt> }, { role: "user", content: prompt }], thinking: { type: "disabled" } }); const text = completion.choices[0]?.message?.content`.
- The SDK is never imported in any client component (`product-dialog.tsx` fetches plain `/api/products/{id}/recommendations`).

## API route behavior
1. Load product by id (`.catch(() => null)` guard) → 404 `{"error":"المنتج غير موجود"}` if missing.
2. Candidates: `isAvailable: true`, exclude self, **same listingType preferred** (donor-style narrowing), `take: 40`, ordered rating desc then trustScore desc; broadened to all available products if same-listingType is empty. Select: id/nameAr/pricePerDay/rating/trustScore/category.nameAr (+ categoryId, images, primaryImage needed for fallback + image resolution). Empty candidates → `{"recommendations": []}`.
3. Compact Arabic prompt: current product (name, category, price دج/اليوم, rating) + numbered candidate lines (id | name | category | price | rating | trust), asks for the 4 most relevant for a renter, answer ONLY as a JSON array of ids in relevance order (format-only fake example ids to avoid echo-bias).
4. `Promise.race` between the SDK call and a 5s timeout (`LLM_TIMEOUT_MS = 5_000`, timer cleared in `finally`; inner try/catch makes the call never reject → no unhandled rejections). On timeout/error → `null` → silent fallback (no user-facing error).
5. Parse ids with donor regex `/[a-z0-9]{20,}/g` preserving model order; map back to candidates; dedupe; cap at 4; if fewer than 2 resolve → fill from fallback (no duplicates).
6. Fallback (heuristic): top 4 same-category candidates by rating desc, trustScore desc; if category empty → global top by rating+trustScore.
7. Response: `{ recommendations: [{ id, nameAr, pricePerDay, primaryImage, rating }] }` — `primaryImage` resolved exactly like the catalog route (`p.primaryImage || images.find(is_main)?.url || images[0]?.url || null` via `parseJsonArray` from `@/lib/session`).
- Conventions kept: `import { db } from "@/lib/db"`, bare JSON, Arabic JSDoc header, Arabic error strings.

## product-dialog.tsx UI
- Checked props first: `ProductDialogProps` has NO `onSelect`/`onProductChange` → cards are **display-only, non-clickable** (dialog not restructured, per instructions).
- Lazy-fetch once per product id: state cache `recsByProduct: Record<productId, RecommendationItem[]>` + `useRef` in-flight guard (StrictMode-safe); body is already keyed by `product.id` in `ProductDialog`.
- Section appended after the booking form (default state): header «توصيات ذكية» with `Sparkles` icon; `overflow-x-auto` horizontal row of up to 4 compact cards (w-36 shrink-0): small image (or Sparkles placeholder), truncated nameAr (title attr), `{formatDZD(pricePerDay)}/اليوم`, star rating — all matching the file's sovereign styling patterns.
- Silent-fail: renders nothing while loading, on fetch error, or empty list (donor behavior). No emojis.

## Verification evidence (real responses, dev server port 3000)
1. `bunx tsc --noEmit` → **exit 0**.
2. curl smoke tests (ids from `GET /api/catalog`, 21 seeded products, all rental):
   - `GET /api/products/cmrgc8pxt000hv9q2wic73vfl/recommendations` (قفطان جزائري ملكي ذهبي) → **200**, 4 recs: قفطان عروس أزرق ياقوتي (22000), قفطان عروس وردي (19000), قفطان بيج تلمساني (17000), فستان سهرة فضي (8500) — time 1.3s.
   - `GET /api/products/cmrgc8pxp000dv9q255vwux80/recommendations` (فستان زفاف أميرة الزهراء) → **200**, 4 recs: قفطان عروس أزرق ياقوتي, قرطاسية بخيوط الذهب, قفطان عروس وردي, قفطان بيج تلمساني — time 1.2s.
   - `GET /api/products/cmrgc8py4000zv9q2w3s3cesf/recommendations` (قرطاسية بخيوط الذهب) → **200**, 4 recs, time 1.25s.
   - unknown id `zzzz0000yyyy0000xxxx0000` → **404** `{"error":"المنتج غير موجود"}` in 22ms.
3. **Which path served — verified explicitly both ways** (temporary probe, then reverted):
   - LLM path: temporary `console.log` of model text showed the model returned `` ```json ["cmrgc8pxx...","cmrgc8py60...","cmrgc8pyb0...","cmrgc8py90..."] `` — the regex parsed all 4 real ids in model order; the 4th pick (فستان سهرة فضي, rating 4.4) is a genuine cross-category LLM choice, not fallback order. All production responses took ~1.1-1.3s application time → **LLM path served**.
   - Fallback path: with `LLM_TIMEOUT_MS` temporarily set to 1ms, modelText logged `null` and the endpoint still returned **200 in 27ms** with same-category top-4 by (rating desc, trustScore desc): أزرق ياقوتي 4.9, وردي 4.8, بيج تلمساني 4.7, تقليدي أحمر 4.7 — fallback engages with no user-facing error. Both probes reverted; final file re-read to confirm clean.
4. `tail -60 dev.log` — no compile errors, no z-ai SDK errors; requests logged as `GET /api/products/.../recommendations 200 in ~1.2s`; `GET / 200` after the dialog edit (page compiles). Pre-existing unrelated noise: `.zscripts/dev-supervisor.sh` lines and other agents' auth traffic.
5. No test files, no emojis. Forbidden files untouched (git shows system-view/vendor-view modified by other agents, not by 7-d).
