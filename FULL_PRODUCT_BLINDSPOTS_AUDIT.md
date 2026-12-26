# FULL_PRODUCT_BLINDSPOTS_AUDIT.md — ROUND 3: The 5 Remaining Blind Spots

**Repo:** Mirxou/ReadyRent_Gala (STANDARD) — local `main @ 7ed2e33`.
**Baseline note:** `a81ddd4` = `b1e58ca` + 1 commit adding only `DEEP_INTERNALS_AUDIT.md` (Round 2 report); `7ed2e33` = `a81ddd4` + 1 commit adding only this Round 3 report. `git diff --stat b1e58ca..HEAD -- ':!*.md'` is **empty — zero source-code drift** across all three heads; every `file:line` below is valid for the current tree (re-verified 2026-12-26).
**Method:** strict read-only; every finding cites `file:line` with ≤6-line quotes; severity CRITICAL/HIGH/MEDIUM/LOW; unprovable items `UNVERIFIED`; no secrets or real user data. Nothing from Round 1 (`PROJECT_AUDIT_SNAPSHOT.md`) or Round 2 (`DEEP_INTERNALS_AUDIT.md`) is repeated.

---

## 1. Frontend Views Forensic Scan (`src/views/*` + `src/shared/components/*`)

55 view files (~11,837 lines) + 8 `sovereign` shared components, each fetch cross-checked field-for-field against its actual `route.ts`.

### 1.1 View inventory table

| View | Purpose | API endpoints called | Status | Evidence |
|---|---|---|---|---|
| `bookings-view.tsx` | Renter lifecycle: pay/cancel/start/release/renew/review + returns | GET `/api/bookings`, `/api/wallet`; POST pay/cancel/release/renew; PATCH status; POST `/api/reviews`; GET/POST `/api/returns` | **WORKING_WIRED** | all 20+ `BookingItem` fields incl. `hasReviewed`/`canCancel`/`refundPercent` verified (bookings-view.tsx:106-833 ↔ bookings/route.ts:42-91) |
| `disputes-view.tsx` | Dispute charter: open/case dialog/reply/evidence/resolve/appeal/ledger | 7 dispute endpoints + `/api/bookings` | **WORKING_WIRED** (one silent fetch, F-D1) | disputes-view.tsx:220-556 ↔ disputes/[id]/route.ts:96-160 |
| `system-view.tsx` | Public stats + staff revenue/audit + admin sections + analytics | `/api/system?audit=1`, session, 5 analytics routes, all admin children | **WORKING_WIRED** (hardcoded uptime label, F-D8) | system-view.tsx:56-447 ↔ system/route.ts:24-40 (money fields admin-gated, view honors via `hasRevenue`) |
| `wallet-view.tsx` | Balance/ledger/topup/withdraw/P2P transfer | wallet GET + 5 POST routes + resolve-recipient | **WORKING_WIRED** (no client amount validation, F-D6) | wallet-view.tsx:79-185; limits match server consts (topup/route.ts:12-13) |
| `services-view.tsx` | Occasion services catalog + booking dialog | GET `/api/services`, POST `/api/services/book` | **WORKING_WIRED** (status label hardcoded, F-D12) | services-view.tsx:171-406 ↔ book/route.ts:44-55,132-143 |
| `auth-dialog.tsx` + `auth-forms.tsx` | Login/register/forgot/reset/OTP/Google | 7 auth endpoints | **WORKING_WIRED** (dev-only demo creds + `dev_token`/`dev_code`, gated `NODE_ENV !== "production"`: auth-dialog.tsx:36-43, forgot-password/route.ts:114-117) | auth-dialog.tsx:97-191; auth-forms.tsx:63-260 |
| `identity-view.tsx` | KYC selfie + community voting + vouching | identity GET/POST(vouch/vote)/submit POST/DELETE | **WORKING_WIRED** (errors render in gold success-styled banner, F-D4) | identity-view.tsx:92-232 ↔ identity/route.ts:82-120 |
| `vendor-view.tsx` + `vendor/*` | Vendor dashboard, orders, accounting, KYB, payouts, review moderation, product CRUD | 12 endpoints | **WORKING_WIRED** | vendor-view.tsx:157-548 ↔ dashboard/route.ts:54-100; product-form-dialog ↔ admin/[id]/route.ts:54-73 exact |
| `artisans-view.tsx` | Artisan directory + per-service booking form | GET `/api/artisans`, POST `/api/services/book` | **PARTIAL** — reads `message_ar`/`message` the route never returns; no session gate; no past-date guard (F-D2, F-D7) | artisans-view.tsx:98,115-120 ↔ book/route.ts:132-143 (returns `{booking{...}}` only) |
| `dashboard-view.tsx` | Profile stats, account settings, wishlist | wishlist GET/POST, profile GET/PATCH, change-password | **WORKING_WIRED** (wishlist remove fails silently, F-D3) | dashboard-view.tsx:155-350 ↔ profile/route.ts:225 |
| `social-view.tsx` | Trust card + vouch feed + manual vouch | social feed/score-me/vouch | **WORKING_WIRED** | social-view.tsx:102-149 ↔ feed/route.ts:66-94, score/me/route.ts:37-54 |
| `plans-view.tsx` | Subscriptions + insurance + fee table | plans/wallet/subscribe/cancel/insurance-purchase | **WORKING_WIRED** (static fee table, hardcoded "most popular" by array index, F-P5) | plans-view.tsx:45-132 ↔ plans/route.ts:32-53 |
| `contracts-view.tsx` + `contracts/*` | Contract list/detail/sign/print | contracts GET, [id] GET, sign POST | **WORKING_WIRED** (timeline fabricates timestamps + dead branches, F-P7) | contracts-view.tsx:66-109 ↔ sign/route.ts:29-48; SignaturePad PNG ≤600KB matches server regex :50-62 |
| `product-dialog.tsx` + `product-dialog/*` | 2-step booking journey + cart + waitlist | bookings POST, pay, waitlist, reviews, recommendations, cart-items | **WORKING_WIRED** (sale flow = dead-end, F-P8; fee preview hardcoded 10%, F-P14) | product-dialog.tsx:225-347 ↔ bookings/route.ts:129-176; PayScreen reads server `quote.renterFeeShare` (booking-screens.tsx:139-140) |
| `cart-view.tsx` | Multi-item cart batch checkout | cart GET/POST, items/[id] DELETE/PATCH | **WORKING_WIRED** (global `busy` couples rows; no client date validation, F-P11) | cart-view.tsx:72-143 ↔ cart/route.ts:76-84 |
| `bundles-view.tsx` | Bundle catalog + calc + wallet booking | bundles GET, calculate-price, book | **WORKING_WIRED** (missing 403 KYC-specific handling, F-P15) | bundles-view.tsx:50-162 ↔ calculate-price/route.ts:77-87, book/route.ts:196-215 |
| `catalog-view.tsx` | Product grid + search + filters | GET `/api/catalog?category&type&q` | **WORKING_WIRED** (category count chip shows filtered count, F-P6) | catalog-view.tsx:59-63 ↔ catalog/route.ts:60-95 |
| `guides-view.tsx` | Local services + artisans directory | GET `/api/guides?category=` | **WORKING_WIRED** | guides-view.tsx:36-37 ↔ guides/route.ts:36-73 |
| `cms-view.tsx` | CMS page render | GET `/api/cms/pages/[slug]` | **WORKING_WIRED** — DOMPurify allowlist + FORBID script/style/iframe (cms-view.tsx:32-49,75-99,200) | cms-view.tsx:116 ↔ pages/[slug]/route.ts:26-28 |
| `contact-view.tsx` | Contact form | POST `/api/contact` | **WORKING_WIRED** | contact-view.tsx:59-64 ↔ contact/route.ts:50-56 |
| `notifications-view.tsx` | Notification list + mark-all-read | notifications GET/POST | **PARTIAL** — mark-all-read result ignored, optimistic update never rolled back (F-P1) | notifications-view.tsx:41-71 ↔ notifications/route.ts:18-28,45-50 |
| `oracle-chat.tsx` | Floating LLM chat | POST `/api/oracle` | **WORKING_WIRED** | oracle-chat.tsx:46-51 ↔ oracle/route.ts:41-78 |
| `vendors-view.tsx` | Vendor directory | GET `/api/vendors` | **WORKING_WIRED** | vendors-view.tsx:26-37 ↔ vendors/route.ts:14-29 |
| `blog-view.tsx` | Magazine list | GET `/api/blog` | **WORKING_WIRED** (title/excerpt as React text nodes — escaped; only seeded `imageUrl` in `<img>`) | blog-view.tsx:24-126 |
| `types.ts` | Shared types + signature parser | — | **WORKING_WIRED** | parseSignatureData (types.ts:342-373) matches sign/route.ts:102-112 |
| `disputes/{reply-composer,evidence-attach,appeal-form,admin-resolution}` | Case sub-forms | via parent `post` | **WORKING_WIRED** — payloads `{content}` / `{fileName,dataUrl,note}` / `{reason,description}` / `{resolution,note}` all consumed field-for-field | evidence-attach.tsx:43-49 ↔ evidence/route.ts:83-87; appeal-form.tsx:31-33 ↔ appeal/route.ts:50-55 |
| `product-dialog/{booking-form-screen,booking-screens,product-heartbeat,recommendations-grid}` | Booking journey screens | heartbeat GET analytics/live | **PARTIAL** — heartbeat mislabels bookings as "live viewers" and renders failure as real `0` (F-P2) | booking-screens.tsx:139-140; product-heartbeat.tsx:49-63 |
| `sections/catalog-hero.tsx` | Landing hero | none | **UI_MOCK_OR_STUB** — hardcoded platform stats animated as real counters (F-P4) | catalog-hero.tsx:32-38 |
| `sections/customer-reviews.tsx` | Landing testimonials | none | **UI_MOCK_OR_STUB** — 5 fabricated reviews with Algerian names + unearned "عميل موثّق" verified badges on a trust-centric platform (F-P3) | customer-reviews.tsx:30-31,124,149-152 |
| `sections/cta-section.tsx` | Landing CTA copy | none | UI_MOCK (static copy, no fake numbers — benign) | cta-section.tsx:49-50 |
| `contracts/contract-timeline.tsx` | 5-phase lifecycle | display only | **PARTIAL** — `signedAt` printed as timestamp of `escrow_locked`/`active`/`completed`; `disputed`/`judged`/`void` branches unreachable (backend never sets them) (F-P7) | contract-timeline.tsx:76-95,212-226 |
| `contracts/contract-print.tsx` | Printable contract + certificate | display only | **WORKING_WIRED** — renders server-stored `terms/parties/contractHash/renterSignature` | contract-print.tsx:41-47,228-293 |

**Shared `sovereign` components — 8/8 ALIVE, zero dead decoration** (sovereign-button 30+ importers incl. page.tsx:12; statistics-bar single consumer catalog-hero:5 — but fed fake data; animated-counter only via statistics-bar.tsx:5). Dead code found: only `views/types.ts:332-333` vestigial `ContractParty.signedAt/ipAddress` and the timeline's unreachable `disputed/judged` branches (F-P7).

### 1.2 View-layer findings

**F-P1 — MEDIUM · notifications mark-all-read ignores result, optimistic state never rolls back.** `src/views/notifications-view.tsx:60-64`:
```ts
await apiSend("/api/notifications", "POST");
setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
onUnreadChange?.(0);
```
`apiSend` never throws (api-client.ts:62-64 returns `{ok:false}`), so a failed request still zeroes the badge client-side.

**F-P2 — MEDIUM · "يشاهدون الآن" (watching now) counts bookings, not viewers; failure renders `0` as truth.** `src/app/api/analytics/live/activity/[productId]/route.ts:28-33` counts `booking` rows; `src/views/product-dialog/product-heartbeat.tsx:49-51` has a silent catch and `:62-63` defaults render as real numbers.

**F-P3 — HIGH (trust product) · fabricated testimonials + fake verified badges on the landing page.** `src/views/sections/customer-reviews.tsx:30-31`:
```ts
/* بيانات عرض ثابتة — تُستبدل لاحقاً بتقييمات حقيقية من الـAPI */
const DEMO_REVIEWS: DemoReview[] = [ { id: "r1", name: "أمينة بن عمر", ...
```
and `:149-152` stamps `BadgeCheck … aria-label="عميل موثّق"` on every fabricated review. For a platform whose brand is verification, shipping invented reviews with invented names is the most reputationally dangerous facade in the app.

**F-P4 — MEDIUM · hardcoded platform stats animated as if measured.** `src/views/sections/catalog-hero.tsx:32-38` (comment admits: «قيم عرض ثابتة»): 1250+ products / 86+ artisans / 48 wilayas / 98% satisfaction vs seed truth of 20 products / 6 vendors (`prisma/seed.ts:163-182`). Counted up via `statistics-bar.tsx:57` → `AnimatedCounter`.

**F-P5 — LOW · static fee table + "الأكثر اختياراً" hardcoded to index `i === 2`.** `src/views/plans-view.tsx:409-439` duplicates server constants (currently matching: `payments/escrow.ts:11,26`, `booking-create.ts:62`) with nothing syncing them; `:283-287` badges by array position, not a DB flag.

**F-P6 — LOW · "كل الفئات (N)" chip shows the currently filtered count** while a category filter is active — `src/views/catalog-view.tsx:144-146`.

**F-P7 — LOW/MEDIUM · contract timeline fabricates stage timestamps and carries dead UI branches.** `src/views/contracts/contract-timeline.tsx:212-218` prints `contract.signedAt` as the timestamp of `escrow_locked`, `active` AND `completed` stages; `:76-95` defines `disputed`/`judged`/`void` phases no backend transition ever produces (contract statuses: draft→signed→finalized→expired).

**F-P8 — MEDIUM (UX) · "للبيع" (sale) listings are a browseable dead-end.** Catalog cards render sale badges (`catalog-view.tsx:272-276,339`), the dialog opens, then every action is blocked client-side — `src/views/product-dialog.tsx:214-216`:
```ts
if (product.listingType !== "rental") {
  setError("البيع المباشر قيد التفعيل — تواصل مع البائع");
```

**F-P14 — LOW/MEDIUM · client fee preview hardcodes 10% while server uses vendor `commissionRate`.** `src/views/product-dialog/booking-form-screen.tsx:496-499` shows `Math.round(total * 0.1)`; server: `computeServiceFee(rentPortion, vendorProfileForFee?.commissionRate)` (`booking-create.ts:305-313`). Bounded: the authoritative `quote.renterFeeShare` is shown before money moves. UNVERIFIED whether any seeded vendor has a non-default rate.

**F-D1 — MEDIUM · dispute-form booking dropdown fetch fails silently** → user sees a false "لا توجد حجوزات" empty state (`src/views/disputes-view.tsx:535-541`).

**F-D2 — MEDIUM · artisans booking reads `message_ar`/`message` from top level — permanently `undefined`**; the hardcoded fallback «تم إرسال طلب الحجز بنجاح…» always displays (`src/views/artisans-view.tsx:98,115-120` vs `services/book/route.ts:132-143` which returns `{booking{…}}`).

**F-D3 — MEDIUM · wishlist remove: silent failure, button appears dead** (`src/views/dashboard-view.tsx:169-177` — code comment admits «صامت عند الفشل»).

**F-D4 — LOW · identity-view renders API errors in the gold celebratory `role="status"` banner** instead of a red alert (`src/views/identity-view.tsx:118-121 → 280-288`).

**F-D6 — LOW · wallet dialogs do no client amount validation** (`Number("") === 0` passes to the API; `min={500}` decorative because submit is `onClick` not form submit — `wallet-view.tsx:127-150,177-185,481,610`). Server rejects cleanly.

**F-D8 — MEDIUM · "نبض النظام" badge is a hardcoded string, not a measurement.** `src/app/api/system/route.ts:100`: `uptimeLabel: "نشط — الجزائر (UTC+1)"` rendered as a live status (`system-view.tsx:102-105`).

**F-D12 — LOW · service receipt status hardcoded «قيد الانتظار»** (`src/views/services-view.tsx:246-251`) — currently truthful (status is always pending), breaks the day the route changes.

**F-P1b/P9 — LOW · documented silent fetch failures** (reviews/recommendations/product-heartbeat/reviews-moderation set empty states on failure with admission comments — e.g. `product-dialog.tsx:130-132` «فشل صامت»; vendor sees empty moderation queue indistinguishable from "no pending reviews" — `reviews-moderation.tsx:26-27`).

**Clean hunts (evidence of absence):** zero `catch {}` or console-only catches across all 55 files (every catch sets error state or is a documented defensive parser); zero dead buttons/`onClick={() => {}}`/TODO/FIXME; no optimistic updates except F-P1 and identity's post-`ok` flip; no hardcoded data arrays rendered as real except the three landing decorations (F-P2/P3/P4); **zero field-level API-contract breaks** — every payload/response verified both directions (full verification matrix in method notes); fields views send that routes ignore: none; fields views read that routes never return: only F-D2.

---

## 2. Remaining ~60 API Routes Audit

Round 2 covered: bookings pay/cancel/renew/status/escrow trio, payments (chargily/webhook/methods), wallet family, auth family, contracts, disputes core (create/get/messages/resolve), identity, vendors/kyb, oracle, health internals, admin money-queue concurrency. This chapter covers **everything else** — 46 route files across 3 batches.

Gate conventions (verified): `requireSession` (401) / `requireRole(...roles)` (401/403) / `requireVendor` (session+role+`Vendor.userId` binding, vendor-gate.ts:40-63) / `optionalSession` (public + honest 503). CSRF: `src/proxy.ts:94-96` matches `/api/:path*` — **origin-check only; no rate limiting exists in middleware**; per-route limits via in-memory `src/lib/rate-limiter.ts` only.

### 2.1 Marketplace CRUD family (batch 1)

| Route | Methods | Auth/Role gate | Ownership | Findings |
|---|---|---|---|---|
| bookings/cart | GET/DELETE/POST | requireSession; KYC on POST | userId-scoped | checkout reuses `createBookingCore` (cart/route.ts:138) — correct pipeline; no rate limit |
| bookings/cart/items[/id] | POST; PATCH/DELETE | requireSession | findFirst `{id, userId}` — IDOR clean | whitelisted data builder, no spread; dedupe race (no unique constraint; comment says size/color but query is productId-only — items/route.ts:67-69) |
| bookings/waitlist[/id] | GET/POST; DELETE | requireSession | userId-scoped; [id] IDOR clean | **dead status machine** (F-R7); POST doesn't require product actually unavailable |
| wishlist | GET/POST | GET raw getSessionUser; POST requireSession | userId-scoped + `@@unique` | DB outage returns empty list masquerading as truth (route.ts:53-56) |
| reviews[/id] | GET/POST; PATCH | public GET; POST requireSession; PATCH staff or vendor-of-product | POST booking owner-checked; PATCH IDOR clean | verified-buyer enforced; **no POST rate limit; no `@@unique(bookingId)` → dup race skews rating** (F-R5) |
| bundles[/id] | GET | public | n/a | read-only catalog; `Bundle.totalPrice`/`validDays` dead fields |
| bundles/[id]/book | POST | requireSession + KYC + wallet RL 20/min | own wallet | **HIGH: real money but no availability/conflict/deposit/subscription-limit; `productId: null`** (F-R1-F-R3) |
| bundles/[id]/calculate-price | POST | public (documented) | n/a | integer-safe math matching book exactly |
| artisans | GET | public | n/a | loads 120 services then filters per artisan in JS (route.ts:67-93) — O(n×120), unthrottled |
| guides | GET | public | n/a | clean; capped 60/30 |
| services[/book] | GET; POST | public; requireSession + RL 20/min/IP | own booking | **book writes zero-DZD `Booking(pending)` with no payment, no KYC gate** (F-R8) |
| catalog | GET | optionalSession | wishlist ids scoped | `take:60`, no N+1, response whitelists 4 vendor fields — no leak |
| products/[id]/availability | PATCH | requireVendor | `{id, vendorId}` — IDOR clean | admin-without-store rejected (documented) |
| products/[id]/recommendations | GET | public | n/a | **unauthenticated, unthrottled LLM call per request** (F-R6) |
| products/admin[/id] | GET/POST; GET/PATCH/DELETE | `CATALOG_MANAGER_ROLES` (admin/staff/vendor) + vendorOwnsProduct | IDOR clean | POST auto-creates Vendor row for unbound vendor-role user — vendor-role = instant storefront, no KYB (route.ts:239-246); PATCH stores non-array `images` via raw `String()` (admin/[id]/route.ts:239-242) |
| plans | GET | optionalSession | `mySubscriptions` scoped | read-only, clean |

### 2.2 Platform/engagement family (batch 2)

| Route | Methods | Auth/Role gate | Ownership | Findings |
|---|---|---|---|---|
| notifications | GET/POST | requireSession | userId-scoped | clean; `unread` counted over latest 25 rows only → badge caps at 25 (route.ts:12-19); no per-item read; no cursor pagination |
| cms/pages[/slug] | GET | public | n/a | published-only; **no write route exists app-wide** — content frozen at seed (F-R2b) |
| blog[/id] | GET | public | n/a | published-only, `take:12`, no pagination beyond |
| contact | POST | public, 3/hr/IP | n/a | writes **Notification to the first `role:"admin"` user with no `orderBy`** — nondeterministic target (route.ts:79-85); silent 201 when zero admins; no honeypot |
| subscriptions/subscribe | POST | requireSession + RL | own wallet | **real atomic wallet debit, server price** (route.ts:68-104); no Chargily; can stack all 4 plans simultaneously |
| subscriptions/cancel | POST | requireSession | userId-scoped | **no refund, no pro-rata** — status flip only (route.ts:37-41 «بلا استرداد») |
| insurance/purchase | POST | requireSession + **KYC** + RL | booking-ownership checked | real debit, server-computed `plan.price`, CAS `updateMany({hasInsurance:false})` anti-double-charge (route.ts:104-115) — **but no policy record and NO claim model/API anywhere** (F-R5b) |
| returns | GET/POST | requireSession | POST: `booking.userId !== user.id → 404` (route.ts:68) | renter-only, dup-active blocked — **but `returnRequest.update` has zero call sites**: every return stays `pending` forever, no refund linkage (F-R6b) |
| disputes/[id]/appeal | POST | requireSession | filer-only (`dispute.userId !== user.id → 403`, route.ts:38) | **DEFINITIVE below; non-transactional 3-write sequence; staff never notified; infinite resolve⇄appeal cycle possible** (F-R7b) |
| disputes/[id]/history | GET | requireSession | participant-only via viewer-role | unbounded messages findMany |
| disputes/[id]/evidence | POST | requireSession + RL 20/min/IP | participant-only | base64 ≤7Mi chars, SVG blocked, sharp magic bytes; stored verbatim with EXIF (same as Round 2 — no difference in this route) |
| analytics/admin/* (dashboard, revenue, sales-report) | GET | STAFF_ROLES | n/a | clean aggregates; days clamped 1-365 |
| analytics/intelligence/report | GET | staff | n/a | **pure counts/sums — no LLM, no prompts, no PII** (corrects any Round-2 assumption) |
| analytics/live/activity/[productId] | GET | public | n/a | read-only aggregates; nothing farmable; leaks per-product booking volume publicly; `totalViews` misnamed (it's booking count) |
| analytics/products/top-products | GET | staff | n/a | **no `$queryRaw` at all — no injection**; loads ALL products + completed bookings into memory (route.ts:34-44) |
| system | GET | optionalSession; revenue admin-only, audit staff-only | n/a | post-H1 gating verified (route.ts:11-19); reset-token hashes masked (`maskAuditAction`, :77) |
| social/feed | GET | optionalSession | n/a | no user free-text in feed — no XSS surface |
| social/score/[userId] | GET | requireSession | any-member read (documented design) | exposes only firstName/username/score/counts — low-risk enumeration |
| social/vouch/[userId] | GET/POST | POST requireSession | n/a | all guards present and ordered: RL 10/hr/user, self-vouch blocked, verified-sender required, 20-received cap, unique pair + P2002 race catch (lib/vouch.ts:30-82) |

### 2.3 Admin/staff/vendor family (batch 3)

| Route | Methods | Auth/Role gate | Scope | Findings |
|---|---|---|---|---|
| admin/activity-logs | GET | STAFF_ROLES | global | token hashes masked (route.ts:46); `limit` capped 200, no cursor → older logs unreachable; **no retention/pruning anywhere** |
| admin/bookings[/stats] | GET | STAFF_ROLES | cross-vendor (by design) | parameterized filters — no injection; stats `escrowHeld` sums `totalPrice` only → **understates held funds by the deposit portion** (stats/route.ts:50-53) |
| admin/kyb | GET | STAFF_ROLES | global queue | **header claims «أول 2KB» previews but code returns FULL KYB document dataUrls to staff** (route.ts:14-16 vs :104) — doc-image audience wider than the admin-only decision gate |
| admin/kyb/[id]/decision | POST | `requireRole("admin")` + RL 30/min | single submission | CAS `updateMany({id, status:"pending"})` idempotent (route.ts:79-87); reject note mandatory; ActivityLog + Notification best-effort — **`Vendor.isVerified` update also best-effort and never unset on reject** (F-R2c/F-R3c) |
| admin/payout-requests[/id] | GET; PATCH | GET staff; PATCH `admin` + RL 30/min | global queue | CAS transitions + audit trail + `transferRef` required for mark_paid (route.ts:31-78,125-134) — clean (money-math already covered in R2); exposes `accountName/accountNumber` (operationally necessary) |
| admin/users[/id] | GET; PATCH | GET staff; PATCH `admin` + RL 30/min | self-guard only | **whitelisted to `role|isActive|isVerified|trustScore` (route.ts:43-50) — no mass-assignment**; trustScore clamped 0-100; but **one admin can grant `role:"admin"` to anyone or demote another admin** (guard covers only self, :65); no admin password-reset exists; no DELETE handler |
| vendors | GET | **public** | `isActive:true` | payload whitelisted — no email/phone/KYB leak (route.ts:15-28); `take:24` fixed — vendor #25+ invisible platform-wide |
| vendors/dashboard | GET | requireVendor (supervision read) | vendor-bound | **renter email exposed to vendor** when username/firstName unset (route.ts:37,80 — Law 18-07 concern); **stats computed over latest-40 bookings only** → revenue/counts silently undercount past 40 (route.ts:35,66-76) |
| vendors/accounting/report | GET | requireVendor | `{product:{vendorId}}` — scoped | **unbounded `findMany` — no `take`** (route.ts:33-36); math matches release formula incl. `vendorCommissionDue` (route.ts:56-66); monthly buckets keyed by `createdAt` not completion (route.ts:98); no renter PII in report — good |
| vendors/payout-requests | GET/POST | requireVendor; POST + RL 10/min | vendorId-scoped | min 1000/max 1M DZD; method+account validation; KYC+KYB double gate (route.ts:208-213); in-tx availability recompute (route.ts:225-258) — clean; **no duplicate-pending cap** → queue clutter possible |
| health | GET | public | n/a | nothing new beyond Round 2 — `{status,database,schema,timestamp}` only |

### 2.4 DEFINITIVE: `disputes/[id]/appeal` state machine (resolves Round-2 UNVERIFIED)

Verified directly in source:

1. **Who**: dispute **filer only** — `src/app/api/disputes/[id]/appeal/route.ts:38` `if (dispute.userId !== user.id) → 403 "فقط صاحب النزاع يمكنه تقديم طعن"`. Since disputes are created only by the renter (`disputes/route.ts:106`), vendor and staff **cannot** appeal.
2. **From**: exactly `["resolved", "closed"]` (`appeal/route.ts:17` `APPEALABLE_STATUSES`, enforced :45).
3. **Effect**: `DisputeMessage(type:"appeal")` + `dispute.status → "appealed"` (:78-81) + system message. **Zero money/escrow interaction.**
4. **Cycle hazard — CONFIRMED**: `resolve/route.ts:21` `RESOLVABLE_STATUSES = ["filed","under_review","mediation","appealed"]`. Staff can resolve an `appealed` dispute back to `resolved`/`closed`, after which the filer may appeal **again** — an unbounded resolve⇄appeal ping-pong with no appeal counter (no such column in the `Dispute` model) and no rate limit on appeal.
5. **Reliability**: three sequential writes, **no `$transaction`** — partial failure leaves the dispute `appealed` without its system-timeline entry; notification goes to the filer only, staff receive nothing (route.ts:90-99).

### 2.5 Cross-batch clean sweeps (evidence of absence)

- **Missing auth gate: none.** Every user/vendor-owned write is gated; every admin route derives role exclusively from DB session via `requireRole` — grep for client-supplied role headers/bodies: no matches.
- **IDOR: none.** All `[id]` mutation routes scope by `userId` or verified vendor ownership before mutating.
- **Mass-assignment: none.** No `data: { ...body }` in any audited route; every write builds a whitelisted object.
- **Rate-limit coverage (INFO):** present only on services/book, products/admin POST, bundles book, insurance, subscriptions, vouch, contact, admin mutations (users/kyb-decision/payout-[id]), vendors payout POST. **Absent** on: cart writes, waitlist POST, wishlist POST (toggle=write), reviews POST/PATCH, availability PATCH, products PATCH/DELETE, recommendations GET (expensive), all six staff GETs — a compromised staff session can scrape the whole corpus unthrottled.

---

## 3. Business Logic, Monetization & Marketplace Subsystems

### 3.1 Subscriptions — `SubscriptionPlan` / `UserSubscription`

**The only enforced perk is `bookingsLimit`.** Sole non-subscription reader of `UserSubscription` in all of `src/`: `src/lib/bookings/booking-create.ts:76-88` (`subIsActive = !!activeSub && (!activeSub.endDate || activeSub.endDate > now)`), applied at :200-209 → 403 `SUBSCRIPTION_LIMIT`; free-plan fallback = 3 bookings / rolling 30 days (:99-104); the whole check is wrapped in catch → `"SKIP"` (:118-121) — limit failure never blocks a booking.

**Payment is real but wallet-rail only** — `src/app/api/subscriptions/subscribe/route.ts:77-80`:
```ts
await tx.user.update({
  where: { id: user.id },
  data: { walletBalance: { decrement: plan.price } },
});
```
Atomic with `Transaction(EXPENDITURE)`; no Chargily path. **No renewal, no expiry cron**: `scheduler.ts:24,41` runs exactly two sweeps (late-fee + recurring renewal) — neither subscription-aware; `status:"expired"` is never written anywhere, so `/api/plans` and `plans-view.tsx:221-237` render expired subscriptions as «اشتراكك النشط … حتى <date>» indefinitely. **Cancel keeps all money** (explicitly commented «بلا استرداد», cancel/route.ts:37-41).

**Every other advertised perk is dead text.** «تأمين أساسي/متقدم مجاني», «خصم 10%», «توصيل مجاني», «نقاط ثقة مضاعفة», «شارة VIP ذهبية», «مستشار شخصي» exist only as strings in `SubscriptionPlan.features` (`prisma/seed.ts:300-303`) rendered verbatim at `plans-view.tsx:305-311` — nothing reads them. `isPremium` listing boost is granted free-of-charge by staff only (`products/admin/[id]/route.ts:229-236`); commission is always `Vendor.commissionRate` (plans never consulted).

### 3.2 Insurance — `InsurancePlan`

**Money path is real and correct; the product behind it does not exist.** Purchase (`insurance/purchase/route.ts`): KYC-gated (:25-27), server-computed `plan.price`, atomic wallet debit with CAS anti-double-charge — :104-115:
```ts
const claimed = await tx.booking.updateMany({
  where: { id: bookingId, hasInsurance: false },
  data: { hasInsurance: true },
});
if (claimed.count === 0) throw new Error(INSURANCE_ALREADY);
```
**There is no `InsuranceClaim` model, no claim API, no claim UI** — schema has only `InsurancePlan` (schema.prisma:689); `claimType/claimedAmount` belong to `Dispute`, a different subsystem. `hasInsurance` is read nowhere in release/refund/dispute logic (only display «· مؤمَّن», vendor-view.tsx:428). The booking-attach branch has **no UI caller** (plans-view.tsx:132 sends `{planId}` only; grep تأمين in product-dialog = 0 hits) — so the "optional insurance shown before booking" claim in the fee table is false. A standalone purchase leaves no redeemable entitlement: money in, ledger rows, nothing else ever out. **Verdict: buy-only button. HIGH.**

### 3.3 Bundles — `Bundle` / `BundleItem`

`calculate-price` math is integer-safe (subtotal = Σ pricePerDay×days, `Math.floor` discount, days capped 1..365 — calculate-price/route.ts:57-75). `Bundle.totalPrice`/`validDays` are never used in math — display-only. **`book` is a bespoke parallel pipeline that bypasses the core**: it reuses only `ensureContract` (book/route.ts:194) — no `createBookingCore`, no commission, no deposit, no `checkSubscriptionLimit`, no fee-payer logic — and creates the booking with **`productId: null`** (:129-132, comment «الباقة ليست منتجاً واحداً — لا بائع مباشر»). Consequences, all confirmed in source:

- **CRITICAL — bundle escrow pays nobody.** At release, `booking-core.ts:935` `const vendorId = booking.product?.vendorId ?? null;` → null for bundles → the payout block is skipped (`:1062-1063` `if (vendorId) { tx.payoutRecord.create({...}) }`), while commission is still computed (:948-953) and booked to `PlatformRevenue` (:1078-1094). Renter paid 100% into escrow; on release the platform books ~10% commission and the ~90% "vendor net" is credited to **nobody** — stranded off-ledger.
- **HIGH — cross-path double-booking.** `productId: null` makes bundle bookings invisible to the conflict counter (`booking-create.ts:236-243` keys on `productId`), and bundle book never checks its items' existing bookings. The same physical item can be contractually promised twice — once as a product booking, once inside a bundle.
- **MEDIUM — endDate UTC skew.** `book/route.ts:71-80` parses `T00:00:00` at host-local midnight then `.toISOString()` (UTC): on a UTC+1 host a 1-day bundle for `2026-06-10` yields `endDate = 2026-06-09`. UNVERIFIED on prod host TZ (Docker default UTC → latent).

### 3.4 Delivery / Address / Branch — verdict table

| Model | Verdict | Evidence |
|---|---|---|
| `DeliveryZone` | **FULLY DEAD SCHEMA** | grep `deliveryZone|deliveryFee` across `src/` → 0 hits; not even seeded; only inbound edge is the equally-dead `Address.deliveryZoneId` FK |
| `Address` | **DEAD SCHEMA (seed-polluted)** | grep `db.address|prisma.address` → 0 hits in src/; only seed writes 2 demo rows (`seed.ts:322-327`) that no code ever reads |
| `Branch` | **count-only** | sole touch: `system/route.ts:52` `db.branch.count()` → «الفروع» stat; seeded `seed.ts:379-384`; no CRUD/UI; `vendorId` FK never used |
| `LocalGuideCategory` | **LIVE** | read by guides/route.ts:14,21 + services/route.ts:40; consumed by guides-view.tsx:37, services-view.tsx:367 |

Meanwhile the hero advertises «توصيل إلى 48 ولاية» (`catalog-hero.tsx:29,84`) — there is no delivery system at all.

### 3.5 Artisans / Local guides

`Artisan` has **no relation to Vendor or Product** (schema.prisma:172-191) — an uncommissioned standalone directory; "related services" are heuristic string matches (route.ts:81-93, admitting «لا توجد علاقة مباشرة…»). `services/book` writes `Booking{productId:null, status:"pending", escrowStatus:"none", totalPrice:0, extraServices:["service:<id>","artisan:<id>"]}` (book/route.ts:101-118) with the promise «سنتواصل معك قريباً» — **no downstream workflow exists**. **Loophole:** `POST /api/bookings/[id]/pay` accepts this row (requires only `pending`+`none`, booking-core.ts:211) → a 0-DZD charge flips it to `confirmed/held` with a 0-amount Payment and a draft contract — non-financial inquiries polluting the escrow/contract pipeline. The entire Guides/Artisans vertical generates **0 DZD by construction**: `priceRange` strings and WhatsApp CTAs push commerce off-platform.

### 3.6 Reviews

**Verified-buyer: structurally enforced** — `reviews/route.ts:115-123`: booking must exist, belong to the caller (`booking.userId !== user.id → 404`), `status !== "completed" → 400`. **Moderation gate: enforced** — public GET filters `status:"approved"` (:54-55); creates start `pending` (:147). **Rating aggregation: correct on the happy path** — `recalcProductRating` (lib/reviews.ts:12-27) persists a 1-decimal `_avg` over approved reviews on moderation events; correct that creates don't trigger recalc (pending reviews don't change the approved-only average). Gaps: seed ratings are editorial and get replaced by the first moderation event (schema `Product.rating Float @default(0)`, seed.ts:163); **no `@@unique(bookingId)` + no POST rate limit → concurrent duplicate reviews both approvable → double weight**; `isVerified: user.isVerified` is identity-verification, not purchase-verification (flag-name nuance); **vendor can pre-approve/pre-reject reviews of their OWN products** (`reviews/[id]/route.ts:45-53`) with no admin-only mode and no rejection-reason audit — a structural pre-approval bias; no DELETE route, no vendor right-of-reply field exists.

### 3.7 Waitlist

Promise written at creation — `waitlist/route.ts:80`: `message: "سنُعلمك فور توفر «${product.nameAr}» للتأجير."` **The trigger does not exist**: `waitlistItem` is referenced only by its own two route files; `scheduler.ts` has no waitlist job; lifecycle values `notified/fulfilled/expired` (schema.prisma:339) are never written — every row dies as `waiting`. POST also doesn't require the product to actually be unavailable.

### 3.8 Notification map (events that fire vs never fire)

Fire (verified `notification.create` sites): booking lifecycle (created/paid/edited/released/refunded/cancelled/late/bundle/service-request/waitlist-joined/returns), financial (topup, card-pay, transfer, withdraw, subscription, insurance, payout request/decision), trust (KYC/KYB submit+decide), system (review, contract signed, admin user action, contact, dispute appeal/messages). **Never fire:** waitlist availability alert (§3.7), «سنتواصل معك قريباً» service follow-up, subscription expiry reminders. Type drift: `"booking_update"` written (`bookings/[id]/route.ts:294`) outside the documented type set (schema.prisma:352 `trust|financial|asset|system|booking`).

### 3.9 CMS/Blog operational gap

**No write path exists in the entire app**: grep `cMSPage.(create|update|upsert|delete)` and `blogPost.*` → 0 hits in `src/`; only `prisma/seed.ts:359,371`. Content is frozen at seed; draft→published transitions are impossible in-app. XSS defense where rendering happens is solid (DOMPurify allowlist + FORBID script/style/iframe + escape fallback, cms-view.tsx:75-99; blog renders React text nodes).

---

## 4. Full Legal/Contract/Policy Text vs Reality

Full read of `src/lib/bookings/contract-terms.ts` (95 lines, clauses 1-9 + hash input), all seeded CMS pages, contract-print/timeline, email templates, UI promise text. The Promise-vs-Reality verdicts (28 rows, condensed to the material ones):

| # | Promise (source) | Code reality | Verdict |
|---|---|---|---|
| 1 | Late fee 30%/day of daily rent, capped at deposit, deducted from it — بند 6 (`contract-terms.ts:67`) | `LATE_FEE_DAILY_RATE = 0.3` (payments/escrow.ts:11); `computeAccruedLateFee` capped (payments/escrow.ts:62-70); deducted at release (booking-core.ts:961-964,1019-1058) | **FULFILLED** |
| 2 | Funds released after renter confirms receipt — بند 7 (`contract-terms.ts:71`) | renter-keyed `releaseEscrowCore` via `resolveBookingAccess` (booking-core.ts:905-907,976-1097) | **FULFILLED** |
| 3 | «في حالة نزاع، يُحتجز المبلغ حتى يتم الفصل في النزاع» — بند 7 (`contract-terms.ts:72`) | **CONFIRMED BY DIRECT READ: `releaseEscrowCore` checks only `escrowStatus==="held"` + confirmed/active (booking-core.ts:909-925); grep `dispute` in booking-core.ts → zero hits; resolve touches no money** — a renter can open a dispute and self-release escrow the same minute | **BROKEN — CRITICAL** |
| 4 | Parties exchange evidence within 48h — بند 8 (`contract-terms.ts:76`) | no SLA field on `Dispute` (schema:366-388), no timer in scheduler | **UNENFORCEABLE** |
| 5 | «توقيع إلكتروني معتمد وفقًا للقانون الجزائري» (`contract-terms.ts:82`, contract-print.tsx:290-293) | IP+timestamp+hash genuinely recorded (sign/route.ts:102-112) but no accredited trust service; «معتمد» is an overbroad legal-status claim | Technically fulfilled / legally UNENFORCEABLE |
| 6 | BOTH parties agree — بند 9 (`contract-terms.ts:80-82`) | only renter signs; vendor consent is a print-fiction «المؤجر يُعتبر موافقاً… بنشره للمنتج» (contract-print.tsx:228-230) | **PARTIAL** |
| 7 | Care deposit returned «كاملة … مباشرة» to wallet (seed FAQ, seed.ts:366) | credited in-tx **minus late fee** when late (booking-core.ts:964,1032) — «كاملة» false when late | **PARTIAL** |
| 8 | Vendor receives rent «بعد عمولة المنصة» (seed.ts:366) | ledger-only: `PayoutRecord(pending_payout)`; no route ever transitions it (Round 2 §1.3) | **PARTIAL** |
| 9 | 7-day return right (implied consumer right) | **no 7-day window anywhere** — returns POST accepts any confirmed/active/completed booking with no date logic (returns/route.ts:71-76); no refund linkage; `returnRequest.update` → 0 call sites | **BROKEN / ABSENT — HIGH** |
| 10 | Cancel ladder 100% ≥48h / 50% 24-48h / 0% <24h, deposit always back (bookings-view.tsx:637-638) | `computeRefundPolicy` (payments/escrow.ts:80-99) + cancel core (booking-core.ts:761-845) | **FULFILLED** |
| 11 | Wallet withdrawal «التحويل خلال 48 ساعة» (withdraw/route.ts:71,85; wallet-view.tsx:198,713) | money debited instantly; only a `WITHDRAWAL` transaction note; **no fulfillment pipeline, no admin queue references WITHDRAWAL** | **BROKEN — HIGH** |
| 12 | Paid plan perks: «خصم 10%», «تأمين مجاني», «توصيل مجاني» (seed.ts:301-303) | only `bookingsLimit` enforced (§3.1) | **BROKEN — HIGH** |
| 13 | Insurance «تغطية كاملة مع استبدال فوري» (seed.ts:312-314) | charged wallet + `hasInsurance` flag; **no claim mechanism** (§3.2) | **BROKEN — HIGH** |
| 14 | «توصيل إلى 48 ولاية» (catalog-hero.tsx:29) | no delivery code at all; DeliveryZone dead schema | **BROKEN — HIGH** |
| 15 | Hero stats 1250+ products / 86+ artisans / 98% satisfaction (catalog-hero.tsx:33-38) | hardcoded vs seed truth 20/6 | **BROKEN — HIGH (false advertising)** |
| 16 | «متجر موثّق» badge (vendor-view.tsx:326, vendors-view.tsx:106, catalog-view.tsx:312) | badge = KYB-approved `Vendor.isVerified` (admin/kyb/[id]/decision/route.ts:112) — but catalog visibility is NOT gated (catalog/route.ts:19-37) and product creation is not KYB-gated (products/admin/route.ts:86-90) | **PARTIAL** |
| 17 | Privacy: «نحمي بياناتك الشخصية وفقاً للتشريع الجزائري» (seed.ts:361) | **no account-deletion endpoint** (profile route GET/PATCH only, auth/profile/route.ts:56,93), no export — Law 18-06 rights unimplementable | **BROKEN — HIGH** |
| 18 | Terms consent «فإنك توافق على هذه الشروط» (seed.ts:362) | two-sentence shell, no version, no substantive clauses | **PARTIAL** |
| 19 | LATE_WARNING email: «سيتم الخصم مباشرة من وديعتك» (late-check.ts:92-95) | deduction happens only if/when release runs — an unreleased overdue booking accrues nothing actually charged | **PARTIAL** |
| 20 | 15-day refund deadline per Law 18-05 art.22 (`schema.prisma:518`, written booking-core.ts:822,1225) | `refundDeadline` is write-only metadata — 0 readers, no alarm | **PARTIAL** |
| 21 | Contract hash snapshot | `sha256(bookingId + ":" + terms)` frozen at payment (`contract-terms.ts:88-95`, `booking-core.ts:142-159`); print renders stored text (contract-print.tsx:41-47) — old contracts keep their signed text | **FULFILLED** (no explicit `termsVersion` field) |
| 22 | Contact «سنرد خلال يوم عمل» (contact-view.tsx:22, page.tsx:711) | message stored as Notification; no ticketing/SLA | **UNENFORCEABLE (LOW)** |
| 23 | Email kinds `PAYMENT_RECEIPT`/`ESCROW_RELEASED`/`REVIEW_INVITE`/`PAYOUT_*` (email-outbox.ts:15-25) | grep `queueEmail(` → **only caller is late-check.ts:84** — 8 of 9 kinds are dead enum members; no receipts ever sent | **BROKEN (as implied surface) — MEDIUM** |
| 24 | «مبلغك يبقى محتجزاً في الضمان حتى تستلم» (cta-section.tsx:49-50) | escrow hold + renter-keyed release | **FULFILLED** (until a dispute is opened — see #3) |

**Top 5 most dangerous for an Algeria launch:** (1) clause-7 escrow freeze is false during disputes — the platform's own signed-contract text violated by its own flow (CRITICAL); (2) paid insurance with no claims mechanism — Law 18-05 art.32 deceptive-practice exposure (CRITICAL for money-adjacent promise); (3) paid subscription perks that do nothing (HIGH); (4) withdrawal «48 ساعة» with no pipeline — user money debited with no tracked path out (HIGH); (5) privacy promise without deletion/export rights — statutory gap under Law 18-06 (HIGH).

---

## 5. Git Evolution & Unmerged Branch Audit

### 5.1 The `f342201..b1e58ca` range — factual correction

**The range contains exactly ONE commit, not six** — verified by `git rev-list --count f342201..b1e58ca` = **1**, and `git rev-parse b1e58ca^` = `f342201…` (direct parent):

- **`b1e58ca`** (2026-12-26 21:52) — message is an opaque UUID `795b46b6-0769-40fa-82f3-f304ed2bf9a9`. Content: adds `PROJECT_AUDIT_SNAPSHOT.md` (Round 1, +240 lines) + 28 seed PNG binaries + **23 permission-mode-only flips** (`| 0` stat entries: `.zscripts/*`, `scripts/*`, `src/lib/keyed-lock.ts`, `src/lib/kyc/codes.ts`, `src/lib/vendor-gate.ts`, `src/views/admin/*`, `src/views/product-dialog/*`). Total: `52 files changed, 240 insertions(+)`, **zero source-logic changes**.
- On top of the baseline sits **`a81ddd4`** — same UUID pattern, content = `DEEP_INTERNALS_AUDIT.md` only (Round 2 report) — and above it **`7ed2e33`**, content = this Round 3 report only. The source tree is byte-identical to `b1e58ca` across the whole range.

If "6 commits" meant the last six of `main`, they are: `a81ddd4` (R2 report), `b1e58ca` (R1 report), `f342201` (image localization F4 + services booking gate), `d434ae6` (browser walkthrough), `d1e1f5c` (test-data leak purge), `022aaf5` (X38-X53 wave log). **Hygiene finding (MEDIUM):** audit-report commits carrying opaque UUID messages make history unauditable; the 23 silent permission flips inside `b1e58ca` are unreviewable noise.

### 5.2 Branch census (measured 2026-12-26)

24 local branches (incl. `main`), 25 remote-tracking refs (incl. `origin/main`; one fewer than the assumed 26).

| Branch | Ahead/behind vs main | Last commit | Verdict (patch-id via `git cherry`) |
|---|---|---|---|
| `main` | 0/0 | 2026-12-26 | current |
| `feat/phase2-chargily-escrow`, `feat/phase3-payout-requests`, `feat/escrow-trust-engine`, `fix/main-green-sweep`, `feat/standard-rent-sovereign`, `backup-main-pre-team-integration`, `agent-failing-netlify-builds-b053` | 0 ahead | Sep-Dec 2026 | **fully merged ancestors — dead, safe to delete** |
| `chore/security-sweep-npm-lock` | 1/323 | 2026-10-11 | unique commit is **patch-equivalent to a commit already in main** — safe to delete |
| `fix/booking-wizard-price-mismatch`, `fix/phase2-review-moderation`, `fix/phase3-payments-view`, `fix/phase4-admin-nav-orphans`, `fix/phase5-dead-code-surgery` | 1 ahead each | 2026-11-07..12 | each unique commit **patch-equivalent in main** (merged via rebase/cherry-pick with different SHAs) — safe to delete |
| `feat/phase4-admin-completion` | 1/314 | 2026-11-08 | **content-identical to main** (`git diff` empty) — dead |
| `dependabot/npm_and_yarn/dompurify-3.5.1` | 1/305 | 2026-12-06 | **genuinely unmerged.** main still on `dompurify ^3.4.17` (package.json; lock sha512 matches 3.4.17) — the only branch carrying live security-relevant value, since DOMPurify is the CMS/Blog XSS defense (cms-view.tsx:75-99) |
| `dependabot/npm_and_yarn/minimatch-11.0.10` | 1/310 | 2026-12-01 | genuinely unmerged, dev-chain only, low value |
| `dependabot/npm_and_yarn/multi-ce92abd777` | 1/310 | 2026-12-01 | genuinely unmerged (glob + @serwist/next), low value |
| `dependabot/npm_and_yarn/next-16.4.3` / `next-16.4.6` | 3 / 1 ahead | 2026-11-07/17 | genuinely unmerged but **superseded** — main is on `next ^16.5.1`; dead |
| `kilo/dark-willow-hzw` | 2/284 | 2026-12-10 | 2 "wip" commits by kiloconnect[bot] touching **old root-level structure** (`lib/i18n/*`, `app/api/wallet/*`, `app/dashboard/*` — deleted paths in current layout) — **unmergeable against `src/` layout; dead** |
| `feat/readyrent-core-baseline` | 4/509 | 2026-09-26 | contains the project's original 4 commits ("Initial commit" → "complete escrow, late-fee cron, review gating…") — historical origin, content superseded by main's rewritten history; archival value only |
| `fix/ci-cd` | 85/509 | 2026-06-17 | pre-rewrite era (root `lib/` layout); CI repairs from a codebase generation that no longer exists; dead |
| `fix/ci-cd-pipeline` | 6/429 | 2026-08-21 | pre-rewrite era (jest config, README, env example); dead |
| `kilo/dark-willow-hzw`-sibling **remote-only**: `origin/kilo/warm-fable-52b` | 1 ahead | — | single ancient commit "feat(db): add prisma database schema" — baseline-era; dead |

**Summary:** 30 of 32 non-main branches are dead or superseded. Exactly **one branch contains meaningful unmerged work**: `dependabot/npm_and_yarn/dompurify-3.5.1` (security dependency bump protecting the platform's only HTML-sanitization path). `UNVERIFIED`: remote state may have moved beyond the last fetch (dry-run showed no pending refs, but no fresh fetch was forced per read-only discipline).

---

## FINAL OUTPUT — Complete Product Truth Summary

### What works end-to-end (real money, real state, honest errors)

Single-product rental gold path: quote → availability/conflict checks → wallet or Chargily payment → escrow `held` → SHA-256 contract snapshot + renter signature (IP/time recorded) → renter-keyed release with correct commission math, or cancellation with the exact 100/50/0 ladder and deposit return; late-fee accrual capped at deposit; verified-buyer reviews with moderation and correct approved-average aggregation; KYC pipeline gating withdrawals/insurance/bundle checkout; wallet ledger with atomic transactions for topup/transfer/withdraw/subscribe/insurance; vendor payouts queue with CAS transitions, audit trail and KYC+KYB double gate; disputes charter with messages/evidence/history/appeal; auth (password+OTP+Google) with dev conveniences production-gated; admin users/KYB/payouts panels with whitelisted mutations and masked audit tokens; 39 tests passing; the view layer is genuinely wired — 55 files, zero fake successes on money paths, zero dead buttons, zero field-level contract breaks.

### What is half-built (exists, charges or stores, but cannot complete its promise)

1. **Bundles** — payment/escrow/contract wired, but no inventory, no conflicts, no fees, and on release **the ~90% vendor share is stranded off-ledger** (CRITICAL).
2. **Insurance** — real wallet charge, `hasInsurance` flag, and **no claim mechanism whatsoever**; never offered at booking time.
3. **Subscriptions** — real charge + `bookingsLimit` only; no expiry job, no renewal, no other perk, cancel keeps money.
4. **Returns** — paperwork-only inbox; nothing ever approves/rejects/completes; no refund linkage; no 7-day rule.
5. **Waitlist** — rows stored, «سنُعلمك فور توفر» promise has no trigger anywhere.
6. **Dispute appeals** — status-only; no money linkage; filer-only; staff unnotified; unbounded resolve⇄appeal ping-pong.
7. **Withdrawals** — instant debit + «خلال 48 ساعة» promise; no fulfillment pipeline (Round 2 §1.3, now confirmed from the text side too).
8. **Escrow freeze during disputes** — promised in the signed contract (clause 7), absent from `releaseEscrowCore` (confirmed by direct read).
9. **Guides/Artisans vertical** — live directory, free bookings, zero revenue by construction; service rows can be paid into escrow at 0 DZD, polluting the pipeline.
10. **CMS/Blog** — read paths solid (DOMPurify), but **no admin write path exists**; content frozen at seed.
11. **KYB badge state** — rejection never clears `Vendor.isVerified`; approval side-effects best-effort outside the CAS transaction.
12. **Vendor dashboard stats** — computed over the latest 40 bookings only; drifts from the (accurate but unbounded) accounting report.

### What is pure facade or dead weight

Fabricated landing testimonials with fake verified badges (`customer-reviews.tsx`); animated fake platform stats («1250+ منتج», «98% رضا», `catalog-hero.tsx`); «توصيل إلى 48 ولاية» with zero delivery code (DeliveryZone/Address dead schema; Branch count-only); "live viewers" that are booking counts; hardcoded «uptime» pulse label; the "sale" listing flow (browseable, unbuyable, client-blocked only); contract-timeline's fabricated timestamps and unreachable `disputed/judged` phases; 8 of 9 email kinds never sent (no receipts, no payout emails); Terms/Privacy CMS pages that are two-line shells; plan perk texts («خصم 10%», «تأمين مجاني», «توصيل مجاني», VIP) that no code reads; seeded fake reviews as social proof; 30 dead/superseded branches incl. the unmergeable `kilo/*` wip; `Bundle.totalPrice`/`validDays` dead fields; audit-report commits with opaque UUID messages.

### Exact gaps left before launch (ordered by real production risk)

1. **Bundle release money destination** — route bundle escrow to a real vendor/creator destination or block bundle booking until fixed (`booking-core.ts:1062-1064` vs `bundles/[id]/book/route.ts:129-132`). CRITICAL.
2. **Escrow freeze while a dispute is open** — add an open-dispute guard to `releaseEscrowCore` so clause 7 of the platform's own signed contract becomes true. CRITICAL.
3. **Insurance truthfulness** — implement `InsuranceClaim` (model+API+UI) or remove the buy button and coverage copy. HIGH (Law 18-05 art.32).
4. **Subscription perks** — implement or rewrite the `features` copy; add expiry sweep so `/api/plans` stops showing dead subscriptions as active. HIGH.
5. **Withdrawal pipeline** — an admin queue or state machine behind the «48 ساعة» promise. HIGH.
6. **Data rights** — account deletion + data export endpoints to back the privacy page (Law 18-06). HIGH.
7. **Returns adjudication** — vendor/admin transitions or remove the approved/rejected/completed labels. MEDIUM.
8. **Bundle inventory integrity** — per-item availability/conflict checks (or route through `createBookingCore`); fix the UTC `endDate` skew. HIGH/MEDIUM.
9. **Merge `dependabot/npm_and_yarn/dompurify-3.5.1`** (or rebase it onto main); prune the 30 dead branches. MEDIUM.
10. **KYB state hygiene** — move `Vendor.isVerified/kybStatus` updates into the decision transaction; clear `isVerified` on rejection. MEDIUM.
11. **Reviews integrity** — `@@unique(bookingId)` + POST rate limit; reconsider vendor pre-approval of own-product reviews. MEDIUM.
12. **Cost control** — rate-limit the unauthenticated recommendations LLM route. MEDIUM.
13. **Rate limits** on cart/waitlist/wishlist/review writes and staff GETs; duplicate-pending cap on payout requests. LOW/MEDIUM.
14. **Privacy of records** — stop returning full KYB document images to `staff` (or fix the 2KB comment); mask renter email from vendor dashboard; EXIF stripping upstream (Round 2 finding, unchanged). MEDIUM.
15. **Facade cleanup** — replace fabricated testimonials/stats with real queries or remove; fix «كاملة» deposit copy; wire or delete the 8 dead email kinds; build the CMS write path. MEDIUM/LOW.

**One-page bottom line:** the core is real — the rental-and-escrow spine that the brand «ضمان رقمي» advertises functions correctly down to the dinar on single products, and the interface layer is honest to its APIs. But every adjacent monetization promise — bundles, insurance, subscriptions, returns, withdrawals, delivery, and the escrow-freeze clause printed inside the platform's own signed contracts — is either half-wired or fiction, and the landing page decorates it all with invented social proof. The product is a working escrow marketplace wearing four unbuilt products as marketing; closing gaps 1-6 above is the difference between launchable and lawsuit-bait.

*End of Round 3. Read-only verified: only this file was written. Integrity re-check (2026-12-26, at `main @ 7ed2e33`): rev-list `f342201..b1e58ca` = 1; `b1e58ca^` = `f342201`; census 24 local / 25 remote refs; appeal route (filer-only `:38`, `APPEALABLE_STATUSES :17`, non-transactional writes, filer-only notification), `RESOLVABLE_STATUSES` incl. `"appealed"` (resolve/route.ts:21), bundle `productId: null` (book/route.ts:131), payout skip `if (vendorId)` (booking-core.ts:1063), zero `dispute` hits in `booking-core.ts`, `LATE_FEE_DAILY_RATE=0.3` + capped late fee + 100/50/0 ladder (`payments/escrow.ts:11,62-70,80-99`), clause-7 freeze text (`contract-terms.ts:72`) vs unguarded release window (`booking-core.ts:907-925`), fabricated demo reviews (`customer-reviews.tsx:30-31,150-153`) and hardcoded stats (`catalog-hero.tsx:32-38`) — all spot-checks matched the report exactly.*
