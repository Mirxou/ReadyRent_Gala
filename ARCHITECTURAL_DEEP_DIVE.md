# ARCHITECTURAL_DEEP_DIVE.md — ROUND 4
**STRICT READ-ONLY Staff-Architect audit of the STRUCTURAL FOUNDATIONS**

- Baseline verified: `main @ db48ca7` (single delta vs Round-3 baseline `7ed2e33`: audit-doc edit only, `git diff --stat 7ed2e33..db48ca7` = 1 file, 7+/7−).
- Method: line-by-line read of `prisma/schema.prisma` (909 lines, 42 models — count verified `rg -c "^model "` = 42), grep-census of `src/` (40,454 total lines via `wc -l`), full read of the money core, sweeps, logger, locks, outbox, bootstrap, and sampling of routes/views/tests/scripts.
- Compliance: zero source/config/DB writes; only this file created. No Round 1–3 findings repeated except where extended with a deeper structural root cause (marked EXTENDS). No secrets printed.

---

## Executive structural verdict

The codebase is two architectures superimposed: a **disciplined money core** (atomic CAS claims, keyed locks, budgeted transactions, fail-loud invariants) sitting on top of a **structurally weak substrate** — a schema whose relational guarantees exist mostly on paper (a double-entry table with zero writers), a state machine dissolved across ≥7 modules that already disagree with each other (the `overdue` deadlock), a frontend whose single source of truth (`page.tsx` `useState`) four money views bypass, and revenue ledgers written outside the transactions that spend the money they account for. None of this blocks building — all of it compounds interest: every new feature pays the fragmentation tax again.

---

## 1. Schema & Data Model Mastery (`prisma/schema.prisma`, 909 lines)

### 1.1 Index coverage: 15 of 42 models carry any `@@index` (35 total `@@index`, 6 `@@unique`)

Zero-index models (27): `Category`, `Vendor`, `Artisan`, `Bundle`, `BundleItem`, `WaitlistItem`, `DisputeMessage`, `Contract`, `ReturnRequest`, `RefundRecord`, `PayoutRecord`, `PayoutRequest`, `SubscriptionPlan`, `UserSubscription`, `InsurancePlan`, `Address`, `DeliveryZone`, `LocalGuideCategory`, `LocalGuideService`, `CMSPage`, `BlogPost`, `ActivityLog`, `Branch`, `ChatSession`, `IdentityVerification` (verification via grep of `@@index` per model block).

### 1.2 Hot query path × index cross-check (schema vs actual `where:`/`orderBy:` in `src/`)

| Hot path (file:line) | Query shape | Schema support | Verdict |
|---|---|---|---|
| Payments webhook settle: `db.payment.findFirst({ where: { providerPaymentId } })` — `src/app/api/payments/webhook/route.ts:73` | equality on provider id | `Payment.providerPaymentId` — `schema.prisma:451`: **no index, no `@unique`** | Full table scan per webhook; duplicate checkout IDs possible; correctness currently rescued by the primary-id lookup on the preceding line |
| Release/cancel contract fetch: `db.contract.findFirst({ where: { bookingId } })` — `src/lib/bookings/booking-core.ts:145,933` | equality on bookingId | `Contract` block `schema.prisma:403-420`: **no index, and no `@@unique([bookingId])`** | Scan + a genuine integrity gap: `ensureContract` is findFirst→create TOCTOU — two concurrent creators make two draft contracts for one booking; release then finalizes an arbitrary one (`:933`) |
| Notifications list/badge: `db.notification.findMany` per user + `updateMany` — `src/app/api/notifications/route.ts:12,45` | userId + isRead + orderBy createdAt | `Notification` `@@index([userId])`, `@@index([isRead])` — `schema.prisma:360-361` | Missing composite `(userId, isRead)`; badge-count query walks user's full inbox |
| Wallet feed: `db.transaction.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 })` — `src/app/api/wallet/route.ts:28-32` | userId + createdAt sort | `Transaction` `@@index([userId])` — `schema.prisma:477`; **no `(userId, createdAt)` composite** | Sort spills once a user's journal grows |
| Bookings list: `where: { userId }, orderBy: { createdAt: "desc" }` — `src/app/api/bookings/route.ts:16-17` | userId + createdAt sort | `Booking @@index([userId])` — `schema.prisma:286`; no createdAt composite | Same spill class |
| Trust recompute rating chain: vendor by userId → products by vendorId → reviews `(productId in, status)` — `src/lib/trust-score.ts:60,68,74-78`; same shape `src/lib/reviews.ts:12-13` | three hops | `Vendor` has **no index on `userId`** (`schema.prisma:155-168` block has none); `Review` has `productId` and `status` separately (`schema.prisma:240-241`), no `(productId, status)` composite | The hottest derived-value path in the platform is a scan-chain |
| Late sweep candidates: `Booking where status in(...) AND escrowStatus='held'` — `src/lib/bookings/late-check.ts:33-37` | two-column status filter | `Booking` has separate `status` index (`schema.prisma:288`); no `(status, escrowStatus)` composite, no `endDate` index despite string-range predicates `:520-521` | Sweep scans; fine at today's scale, not at fleet scale |
| Renewal sweep: `recurrence in + autoRenew + renewalsLeft + status in + endDate lte + parentBookingId null` — `src/lib/bookings/renewal-sweep.ts:43-54` | 6 predicates | none composite | Silent `take: 50` truncation `:53` (see §5.2) |
| Activity audit reads (System view audit tab) | by user/time | `ActivityLog` **zero indexes** (`schema.prisma:798-809`) | Audit trail is a heap |
| `LedgerEntry` (`schema.prisma:485-503`) | — | indexes exist: `accountId`, `transactionId`, `referenceId` | **Dead table** — see §3.2 |

### 1.3 Dangerous / inconsistent `onDelete` (21 explicit: 20 × `Cascade`, 1 × `SetNull`)

History-destroying cascades — the audit/finance tier dies with the user:

- `User → ActivityLog: Cascade` — `schema.prisma:806`. Deleting a user erases the login/OTP/reset audit trail — the exact rows an incident investigation needs.
- `User → Transaction: Cascade` — `schema.prisma:473`. The user's entire money journal (deposits, escrow holds, refunds) vanishes; wallet balances become unprovable retroactively.
- `User → PayoutRequest: Cascade` — `schema.prisma:578`, while `Vendor → PayoutRequest: SetNull` on the same table `:577` — same row class, two different death policies in adjacent lines.
- `User → IdentityVerification: Cascade` — `schema.prisma:874`, and `User → KybVerification: Cascade` via both edges `:608-609`, plus `Vendor → KybVerification: Cascade` `:608`. KYC/KYB evidence — legally the rows you must *retain* — is destroyed by user or vendor deletion.
- `User → Notification: Cascade` — `schema.prisma:358` (acceptable), `User → Session/Wishlist/CartItem/WaitlistItem: Cascade` `:903,321,307,342` (fine).

Integrity-absent financial rows (no relations declared at all — raw string columns, no FK enforcement, no cascade semantics): `Payment.userId/bookingId` (`schema.prisma:443-444`), `RefundRecord.bookingId/paymentId/userId` (`:511-513`), `PayoutRecord.bookingId/vendorId/userId` (`:536-538`), `PlatformRevenue.bookingId` (`:642`), `EmailLog.bookingId/userId` (`:624-625`). Deleting a Booking leaves every one of these pointing at a ghost; note the contrast: `Contract.bookingId` *is* a real FK (`:417`), so the legal document outlives the booking while the money rows orphan. This inconsistency is the schema-level root cause of "history must survive" violations.

Phantom foreign keys (string columns that reference a table with **no relation declared, no FK, no index**): `Address.deliveryZoneId` (`schema.prisma:709` → `DeliveryZone`), `Branch.vendorId` (`schema.prisma:824` → `Vendor`). `Branch.code` is `@unique` (`:816`) but the vendor link is pure convention.

Dangling-DB protections that do exist and are correct: `RefundRecord @@unique([bookingId, paymentId])` `:530`, `PayoutRecord @@unique([bookingId])` `:553`, `PlatformRevenue @@unique([bookingId, source])` `:649`, `Booking.parentBookingId @unique` `:273`, `Wishlist`/`SocialVouch`/`VerificationVote` pair-uniques `:324,840,892`.

### 1.4 Polymorphic / overloaded columns (the schema fighting relational integrity)

- **JSON-in-String** (unqueryable, unvalidatable blobs): `Product.images/sizeOptions/colorOptions` `schema.prisma:102,111-112`; `Booking.extraServices` `:258`; `Bundle.includes` `:202`; `Dispute.evidenceUrls` `:376`; `Contract.parties/snapshot` `:410,413`; `KybVerification.documents` (data-URLs + VLM verdicts inline) `:597-598`; `IdentityVerification.aiAnalysis` `:863`; `SubscriptionPlan.features` `:663`; `Artisan.specialties` `:185`. (EXTENDS Round 3's evidence-URL note with the full inventory + root cause: SQLite provider forbids `Json`, and nobody re-modeled on the return to SQLite.)
- **Credential material in an audit column**: `ActivityLog.action` stores `reset_token:<bcryptHash>:<expiresAtMs>` — write site `src/app/api/auth/forgot-password/route.ts:96-104`. The activity log is simultaneously an audit trail and a token vault; a third future consumer of `ActivityLog` inherits parsing duties and the table has no type/length discipline.
- **Polymorphic references**: `Transaction.referenceId` — "bookingId or refundRecordId" (`schema.prisma:468`), discriminator only in free-text `note`; `LedgerEntry.referenceId/referenceType` (`:492-493`) — a typed pair, but see §3.2 (dead); `Transaction.type` mixes journals: balance-changing (`INCOME`, `EXPENDITURE`, `DEPOSIT`, `WITHDRAWAL`) and memo-only (`ESCROW_HELD`, `ESCROW_RELEASED`, `ESCROW_REFUNDED`, `TRANSFER`) — `schema.prisma:466` — so "sum INCOME−EXPENDITURE" is the only safe derivation, and nothing enforces which types are balance-changing.
- **Ledger accounts are ad-hoc strings**: `LedgerEntry.accountId` — "wallet, platform, vendor, escrow, etc." (`schema.prisma:488`). There is **no `Account` table**; nothing constrains the format, so a replayed ledger could not reconstruct whose balance moved. (Moot today — zero writers — but the schema advertises a subsystem that doesn't exist.)
- **Overloaded owner field**: `PayoutRecord.userId` is documented as "the renter who paid" (`schema.prisma:538`) — a vendor payout row is owned by the counterparty's id, which makes "list my payouts" impossible to express correctly for vendors.

### 1.5 Nullable foreign keys weakening domain invariants

- `Booking.userId?` and `Booking.productId?` (`schema.prisma:248-249`): a money-holding booking with no owner or no asset is representable. The code fights this with `!` assertions at every use — `booking-core.ts:581` (`userId: booking.userId!` inside a `.catch(() => null)`), `:804`, `:998`, `:1021`, `:1068`, `:1203`, `:1236`; a null there becomes a silent notification drop or a 500 at best.
- `Product.vendorId?` (`schema.prisma:114`): orphan products are sellable; the release path then computes `vendorNetAmount` and **creates no payout row** because `vendorId` is null (`booking-core.ts:1063` `if (vendorId)`) — the vendor's rent evaporates from the payable queue while `PlatformRevenue` books only the commission. Money leaves the renter's wallet and lands in no one's queue.
- `Vendor.userId?` (`schema.prisma:155`): a storefront with no legal owner; contract builder falls back to `vendorEmail = "vendors@standardrent.dz"` constant (`booking-core.ts:82`).
- `Payment.userId?` (`schema.prisma:443`): settle treats it as fail-safe (`settle.ts:69-73` marks payment failed) — correct, but the nullability is why the guard exists.

### 1.6 `String`-typed enums (SQLite forbids Prisma `enum` — the whole schema drifts on strings)

Zero `enum` declarations in 909 lines. String-typed state/choice fields (all typo-prone, none DB-constrained): `User.role` `:40`, `Booking.status/escrowStatus/feePayer/recurrence` `:255-271`, `Dispute.status/claimType/priority` `:372-374`, `DisputeMessage.type` `:393`, `Contract.status` `:406`, `ReturnRequest.status` `:430`, `Payment.status/escrowStatus/method` `:446-448`, `Transaction.type` `:466`, `LedgerEntry.entryType/accountId/referenceType` `:488-493`, `RefundRecord.status/reason/transferMethod` `:516,515,520`, `PayoutRecord.status/transferMethod` `:540,543`, `PayoutRequest.status/method` `:565-566`, `KybVerification.status/organizationType` `:599,592`, `Vendor.kybStatus/organizationType` `:159,156`, `EmailLog.status/kind` `:622,621`, `PlatformRevenue.source` `:640`, `UserSubscription.status` `:677`, `WaitlistItem.status` `:339`, `Notification.type` `:352`, `CMSPage.status` `:772`, `BlogPost.status` `:786`, `IdentityVerification.status` `:862`, `VerificationVote.vote` `:885`, `ChatSession.language` `:848`.

Drift already materialized (evidence the risk is real, not theoretical): `PlatformRevenue` schema comment lists sources as "commission, commission_renter_share, subscription, insurance" (`schema.prisma:640`) but code writes a fifth, `late_fee` (`booking-core.ts:1051`) — comment-level enum drift, and the `@@unique([bookingId, source])` `:649` now admits a `(booking, late_fee)` row type the comment doesn't know about. `Contract.status` comment `:406` matches labels today, but the labels file records past drift ("expired = «منتهي (ملغى)»" variant, `src/lib/status-labels.ts:60-62`).

### 1.7 SQLite → PostgreSQL migration readiness audit (every break/difference point)

The schema header claims "التحويل آمن في الاتجاهين" ("safe both ways") — `schema.prisma:6-13`. That claim is false in five places:

1. **Startup-fatal PRAGMAs**: `src/lib/db.ts:26-27` issues `PRAGMA journal_mode = WAL` and `PRAGMA busy_timeout = 5000` via `$queryRawUnsafe`, and `instrumentation.ts:23` **awaits** `ensureSqliteHardening()` before first request. On Postgres, `PRAGMA` is a syntax error → every boot fails in production `process.exit(1)` (`instrumentation.ts:41-43`). The scripts layer knows this and documents the fix as a future gate (`scripts/self-heal.sh:5-7`), but the gate does not exist.
2. **In-process concurrency backstop disappears**: `keyed-lock.ts:12-26` is a per-process `Map`; its own header admits SQLite single-writer is the cross-instance judge (`keyed-lock.ts:4-5`). Under Postgres multi-instance, the `withBookingLock` serialization (`booking-core.ts:59,196,431`) is cosmetic; correctness then rests solely on the CAS `updateMany` claims — which *do* remain valid — but the maxWait/timeout tuning (`TX_BUDGET`, `booking-core.ts:49`) was calibrated against SQLite write serialization and will behave differently under MVCC contention. Related in-memory state (rate limiter, OTP store) is explicitly documented single-instance: `startup-checks.ts:68-80`.
3. **`LIKE` case-sensitivity flip**: SQLite `LIKE` is ASCII-case-insensitive; Postgres `LIKE` is case-sensitive. Affected searches change behavior silently on cutover: catalog `nameAr/name/description contains` (`src/app/api/catalog/route.ts:26-28`), admin user search (4 fields, `src/app/api/admin/users/route.ts:26-29`), artisans (`src/app/api/artisans/route.ts:40-44`). Arabic is unaffected; **English product/description/user search regresses**.
4. **Int32 vs SQLite's 64-bit INTEGER**: all money is Prisma `Int` centimes. SQLite stores 64-bit; Prisma maps `Int` to PG `INTEGER` (32-bit). Anything that sums — `admin/bookings/stats` `_sum: { totalPrice }` ×4 (`src/app/api/admin/bookings/stats/route.ts:38-51`), revenue totals (`scripts/db-groundtruth.mjs:9`), or a single deposit over 21,474,836 DZD — overflows on Postgres and not on SQLite. Money columns need `BigInt`/`Decimal` at migration time, which is a type change across ~20 fields.
5. **No migration history**: `prisma/` contains only `schema.prisma` + `seed.ts`; the workflow is `prisma db push` (`package.json` `"db:push"`). There is no baseline to `migrate resolve` against; the first `migrate dev` on Postgres must be preceded by a full `migrate diff` baseline.

Also verified non-issues (so they don't get "fixed" needlessly): quoted snake_case table in health check works on both (`src/app/api/health/route.ts:16` thanks to `@map`); nullable-unique `phone` allows multiple NULLs on both (`schema.prisma:38-39`); `Booking.startDate/endDate` as `String` (`:252-253`) compare lexicographically identically on both — the risk is *format discipline*, not engine (see §5.2 timezone); `Boolean` columns are never touched by raw SQL; `DateTime` columns are real `DateTime` and port cleanly.

---

## 2. Code Topology, God-Files & Coupling Audit

### 2.1 Top 15 largest files in `src/` (line counts via `wc -l`, `src/` total = 40,454)

| # | File | Lines | Responsibility count |
|---|---|---|---|
| 1 | `src/lib/bookings/booking-core.ts` | 1,255 | 8: wallet-charge core, renewal-cycle engine, status-transition machine, cancel+refund policy, escrow release+commission+late-fee, admin refund, contract builder/deduper, booking lock registry |
| 2 | `src/views/bookings-view.tsx` | 1,090 | 7: list/filter, pay, release, cancel, renew, review-invite, returns board |
| 3 | `src/views/disputes-view.tsx` | 910 | 5: file dispute, thread, appeal, admin queue actions, evidence viewer |
| 4 | `src/views/system-view.tsx` | 769 | 5: health/audit tab, session probe, 4-endpoint analytics fan-in, intelligence report, role gating |
| 5 | `src/views/product-dialog/booking-form-screen.tsx` | 752 | 4: date/insurance/fee-payer assembly, price preview, submit, recurrence options |
| 6 | `src/app/page.tsx` | 744 | 6: session bootstrap, tab router, header/badges, wishlist bridge, cross-view refresh bus, dialogs shell |
| 7 | `src/views/wallet-view.tsx` | 722 | 5: balance, journal, topup, withdraw, transfer |
| 8 | `src/views/vendor/kyb-panel.tsx` | 659 | 3: KYB wizard, doc upload+VLM preview, status timeline |
| 9 | `src/views/services-view.tsx` | 654 | 3: local services directory + insurance purchase + service-request booking |
| 10 | `src/views/auth-dialog.tsx` | 653 | 4: email+password, phone OTP, Google OAuth, forgot/reset |
| 11 | `src/views/identity-view.tsx` | 621 | 3: face submit, vote queue, score display |
| 12 | `src/views/vendor-view.tsx` | 612 | 5: products CRUD, payouts, KYB entry, orders, stats |
| 13 | `src/views/artisans-view.tsx` | 600 | 2: directory + detail |
| 14 | `src/views/dashboard-view.tsx` | 564 | 4: trust breakdown, quick actions, bookings summary, wallet teaser |
| 15 | `src/views/social-view.tsx` | 519 | 3: vouch graph, score board, tier explainer |

Honorable mentions: `src/app/globals.css` 511; largest API file `src/app/api/vendors/kyb/route.ts` 504. `booking-core.ts` is the single point every money route funnels into (11 importers verified: booking-create, renewal-sweep, 8 booking routes, webhook, bundles book) — the concentration is *good*; the file's internal size is the tax.

### 2.2 `src/lib/*` dependency graph — no circular imports (verified)

Edges (from full `@/lib/` import census):

- `booking-core → {dzd, sentinels, logger, db, keyed-lock, booking-access, status-labels, trust-score, payments/escrow, date, contract-terms}` (`booking-core.ts:9-40`)
- `booking-create → {db, keyed-lock, logger, dzd, roles, payments/escrow, date, booking-core(ensureContract), kyc/gate}` (`booking-create.ts:9-17`)
- `renewal-sweep → {db, booking-core, logger}` (`renewal-sweep.ts:9-11`); `late-check → {db, payments/escrow, dzd, email-outbox, logger}` (`late-check.ts:11-15`)
- `payments/settle → {db, logger, dzd}` (`settle.ts:11-13`); `email-outbox → {db, email, logger}` (`email-outbox.ts:11-13`)
- `trust-score → {db, logger}` (`trust-score.ts:1-2`); `reviews → {db, logger}` (`reviews.ts:2-3`); `vouch → {db, trust-score, rate-limiter}` (`vouch.ts:9-11`)
- Leaves: `roles`, `date`, `dzd`, `phone`, `status-labels`, `utils`, `kyc/codes`, `keyed-lock`, `sentinels` — zero internal imports (`roles.ts:1-8`, `date.ts:1-8` headers confirm single-source consolidation history).

**No cycle exists**: nothing in `payments/` imports `bookings/`; `trust-score` imports nothing above `db`. The layering money←booking←sweeps←scheduler is acyclic. **Remaining tight couplings are semantic, not import cycles**: Booking→Trust (release recomputes renter score, `booking-core.ts:18,1122-1125`), Booking→KYC at the door (`booking-create.ts:17`), Sweep→Email (`late-check.ts:14`), Dispute/Booking via `bookingId` string without a domain service (`disputes.ts` is db-only, `disputes.ts:5`).

**Duplicated helpers across `src/app/api/*`**: session+role guards are the repeated motif — `getSessionUser` re-implemented per route in ≥12 files (census: `auth/session` ×3, `wishlist`/`social/vouch/[userId]`/`identity`/`disputes` ×2 each + others), `requireRole` used by 18 files; each route re-declares the 401/403 mapping. The `auth-gate.ts`/`roles.ts` primitives exist; what's missing is a single `withAuth(handler, {roles})` wrapper, so 100 route files re-paste the same 6-line preamble (structural, verified by the 18-file `requireRole` scatter and 12-file `getSessionUser` scatter).

### 2.3 API contract consistency — transport-uniform, payload-heterogeneous

- 102 route files; `NextResponse.json` in 100 of them. **Success envelopes are resource-keyed ad hoc**: `{bookings}` (`bookings/route.ts:42`), `{reviews}` (`reviews/route.ts:32`), `{vendors}`, `{contracts}`, `{pages}` (`cms/pages`), `{items}` (waitlist), `{stats}` (system), `{user}` — only **12 files** use the `{ok: true}` convention (identity, cart items, waitlist item, vendors/kyb withdraw, notifications mark-read, …). **Errors are uniform-ish**: `{error}` ×106 sites, `{message}` ×2 (`contact/route.ts:100` 201, `auth/forgot-password/route.ts:121`), `{ok:false}` only 1 file.
- `src/lib/api-client.ts:10-16` documents the client contract as "`{ok, data} | {ok:false, error, status}` — نفس الاتحاد الذي تعيده نوى المسار". That claim is **false at payload level and true only at transport level**: `apiGet` keys success on HTTP status (`api-client.ts:26-33`), then dumps whatever body into `data`, so callers destructure `r.data?.bookings` — the "unified union" is a wrapper, not a server convention. Cost: every new route invents its envelope; every client hand-writes the extraction key.
- **Error taxonomy is ad-hoc string literals, not centralized**: ~20 distinct `code:` values scattered across 8 files — `INSUFFICIENT_FUNDS`, `BOOKING_NOT_PAYABLE` (`booking-core.ts:376,385`), `DATE_CONFLICT`, `UNAVAILABLE`, `SUBSCRIPTION_LIMIT`, `INVALID_PRICE`, `INVALID_INSURANCE_PLAN` (`booking-create.ts:9-15`), `RENEWAL_EXISTS`, `RENEWALS_EXHAUSTED`, `RECURRENCE_REQUIRED`, `INVALID_STATUS` (`booking-core.ts:461-503`), `TAMPER_DETECTED` (`contracts/[id]/sign/route.ts`), `ALREADY_IN_CART` (`bookings/cart/items/route.ts`), `FAILED_TO_CREATE_CHECKOUT`, `CHARGILY_NOT_CONFIGURED` (`payments/chargily.ts`). No `ErrorCode` union exists; `api-client.ts:14` types `code?: string`. Human-readable errors are ad-hoc Arabic strings inline at ~106 sites.
- **Validation**: zero schema validators in routes. The one zod mention is a *removal note*: `src/app/api/auth/change-password/route.ts:17` — "zod ← تحقق يدوي بنفس القواعد" (manual checks replaced zod). 46 route files hand-roll `typeof x === "string"` style checks (census). Consequences measured: `Booking.startDate` accepts any string into the money path (`booking-create.ts` → conflict queries `booking-core.ts:516-523` compare it lexicographically), and every route re-implements its own guard preamble (see 2.2).

### 2.4 Exact domain boundaries for a clean modular architecture

| Domain | Current home | Stray obligations to relocate |
|---|---|---|
| **Auth/Identity-Trust** | `auth-gate`, `session`, `kyc/*`, `identity`, `vouch`, `trust-score` | Trust recompute called from booking release (`booking-core.ts:1124`) — replace with domain event |
| **Catalog** | `catalog` route, products/bundles views, `Bundle/BundleItem` | none — cleanest domain |
| **Booking** | `bookings/*` routes + `booking-core` + `booking-create` | Should not import `kyc/gate` (`booking-create.ts:17`) or `trust-score`; consume policies via injected gates |
| **Money/Ledger** | `payments/*`, `wallet/*` routes, `Transaction/PlatformRevenue/Refund/Payout` tables | `walletBalance` direct writes from 8 files (§3.2); `PlatformRevenue` writes split inside/outside tx (§5.3) |
| **Contract/Dispute** | `contract-terms`, `contracts/*`, `disputes.ts`, `disputes/*` routes | `ensureContract` living inside booking-core (`booking-core.ts:142-159`) couples lifecycle to contract |
| **Engagement** | reviews, wishlist, cart, waitlist, notifications, social | `recalcProductRating` called from exactly one route (`reviews.ts:5-9` admits it) |
| **Platform Ops** | admin/analytics/system/cms/blog routes, `scheduler.ts` | analytics re-derive `status:"completed"` literals ×8 files (§3.3) |

---

## 3. Unified Domain Modeling (first-principles analysis, no code written)

### 3.1 Order/Booking polymorphism — one table, four product concepts

`Booking` (`schema.prisma:246-290`) simultaneously represents:

1. **Single-product rental** (`productId` set) — the designed case.
2. **Bundle order** (`productId: null`) — created by `bundles/[id]/book`; the bundle composition lives only in the route's moment of creation (bundle price precomputed, then a booking row with no pointer to the Bundle).
3. **Free service request** (`totalPrice: 0`) — from `services-view`.
4. **Sale listing fulfillment** — `Product.listingType: "sale"` exists (`schema.prisma:110`) while Booking carries `startDate/endDate` rental semantics for every row.

Conflict map per subsystem:

- **Escrow**: variants 2/3/4 distort the held-amount algebra `deposit = payment.amount − totalPrice` (`booking-core.ts:104,766,956`): for bundles the "deposit" derivation reads a Payment whose composition no row records; for `totalPrice: 0` bookings, deposit = whole payment, and the late-fee basis `product.pricePerDay` (`booking-core.ts:962`) is null-safe but meaningless.
- **Contracts**: `ensureContract` builds rental-flavored terms for every booking (`booking-core.ts:106-118` passes `startDate/endDate` even when null → `generateContractTerms` receives `""`); a sale or bundle "contract" is a rental contract with blank dates.
- **Disputes**: `Dispute.claimType` enum has `damage, non_delivery, quality, general` (`schema.prisma:372`) — no vocabulary for bundle-vs-item liability (which of 5 items was damaged?) — the thread must carry it in prose.
- **Cancellation**: refund policy is rent-based (`computeRefundPolicy` on `totalPrice`, `escrow.ts:80-99`); a bundle cancellation has no per-item proration; a free booking passes through with `refundAmount 0` correctly but still consumes the whole cancel pipeline (notifications, contract expiry `booking-core.ts:792-795`).
- **Analytics**: every `status: "completed"` count (`admin/bookings/stats/route.ts:38-51`, `analytics/admin/*`, `trust-score.ts:100`) mixes rentals, bundles, and free requests into one "revenue" number — `totalPrice: 0` rows dilute conversion metrics; no `bookingKind` discriminator exists to filter.
- **Reviews**: verified-buyer link is `Review.bookingId` (`schema.prisma:227`) — works for variant 1 only; bundle purchases cannot produce item-level verified reviews (no booking→bundleItem linkage).

A clean unified model: `Order` (party, totals, state) → `OrderLine` (kind: rental|sale|service|bundle_item, assetId, period, unit price) → money events attach to **Order**, contracts to the **rental lines**, reviews/returns/disputes to **lines**. The schema already has the seam: `BundleItem` exists, and `Booking.quantity/size/color` are per-line fields stranded at header level (`schema.prisma:259-261`).

### 3.2 Money & the (missing) double-entry ledger

**The headline structural fact: `LedgerEntry` is a dead table.** Schema dedicates a comment block to it — "Every financial operation creates at least 2 ledger entries: debit + credit" (`schema.prisma:482-503`) — but `rg "ledgerEntry" src` returns **zero writers**; its only references anywhere are the wipe script (`scripts/seed-wipe.ts:4`) and a ground-truth script that counts empty rows (`scripts/db-groundtruth.mjs:9`).

What actually records money today — four disconnected journals:

| Surface | Writers (verified) | Guarantee |
|---|---|---|
| `User.walletBalance` (mutable counter) | **14 write sites / 8 files**: `booking-core.ts:273,832,1022,1204`; `payments/settle.ts:78`; `bundles/[id]/book/route.ts:125`; `admin/users/[id]/route.ts:158`; `subscriptions/subscribe/route.ts:79`; `wallet/transfer/route.ts:96,100`; `insurance/purchase/route.ts:114`; `wallet/withdraw/route.ts:64` | increments/decrements, no derivability contract |
| `Transaction` (user journal) | inside tx in all money paths (e.g. `booking-core.ts:288-305`, `settle.ts:82-91`) | atomic with the balance change, but mixes balance-changing and memo types (`schema.prisma:466`), polymorphic `referenceId` |
| `PlatformRevenue` (platform income) | **split consistency**: inside tx for bookings (`booking-core.ts:320-328,1049-1057,1078-1093`); **outside tx** for insurance (`insurance/purchase/route.ts:159-167`, best-effort `.catch`) and subscriptions (`subscriptions/subscribe/route.ts:107-115`, best-effort `.catch`) | crash between commit and revenue write = income booked nowhere, forever |
| `RefundRecord` / `PayoutRecord` (manual ops queue) | inside tx (`booking-core.ts:812-826,1064-1075,1215-1229`) | pair-uniques prevent double-issuance (`schema.prisma:530,553`) |

So "balances are provably derivable" is **false today**: replaying `Transaction` reconstructs a wallet only if every one of the 14 balance writes has a matching row and the type semantics hold (e.g., `EXPENDITURE` for renter fee share `booking-core.ts:309-319` vs `EXPENDITURE` for late fee `:1040-1048` are semantically different debits distinguished only by note text). Nothing reconciles `walletBalance` against the journal; there is no checksum, no `balanceAfter` anywhere (that field exists only on the dead `LedgerEntry`, `schema.prisma:491`).

**Minimal exact double-entry event model** (what makes balances self-auditing, expressible without new infrastructure beyond one table + one write path):

- `Account(id, ownerType, ownerId, kind)` — accounts for `wallet:{userId}`, `escrow:{bookingId}`, `platform_revenue`, `vendor_payable:{vendorId}`, `ops:manual`. A ledger without an account registry cannot be replayed; this is the one missing primitive.
- `LedgerEntry(txId, accountId, direction, amountMinor, balanceAfter, entrySeq)` — written **inside** the same `db.$transaction` as every business mutation; two+ rows per event; invariant `Σ debits = Σ credits per txId` checkable by one query.
- Money events become closed loops: `topup`: gateway → wallet; `charge`: wallet → escrow (+ renter-fee: wallet → platform_revenue); `release`: escrow → vendor_payable + escrow → wallet (deposit) + escrow → platform_revenue (commission/late fee); `cancel`: escrow → wallet (per policy). The existing CAS claims (`booking-core.ts:255-261,777-790,976-986,1186-1192`) remain the *idempotence* layer; the ledger becomes the *provability* layer. `Transaction` can be retained as the human-readable projection of `txId`.
- Enforcement seam: a single `postMoneyEvent(tx, event)` function replaces all 14 balance writes; that is the refactoring chokepoint that makes the whole model real.

### 3.3 State-machine centralization — where status vocabulary and transitions actually live

| Location | What it owns | Vocabulary |
|---|---|---|
| `src/lib/bookings/booking-core.ts:61-65` | `VALID_TRANSITIONS` for booking | `pending→confirmed→active→completed` only |
| `src/lib/bookings/late-check.ts:63-66` | **writes** `status: "overdue"` (CAS) | `confirmed/active → overdue` |
| `src/lib/bookings/booking-core.ts:743` | cancel gate | `["pending","confirmed","active"]` only |
| `src/lib/bookings/booking-core.ts:916-922` | release gate | `confirmed/active` only |
| `src/lib/bookings/booking-core.ts:1187` | admin refund gate | `escrowStatus:"held"`, `status != completed` |
| `src/app/api/payments/webhook/route.ts:143` | webhook-side booking confirm | writes `confirmed/held` directly |
| `src/lib/bookings/booking-core.ts:792-795,1198-1201` | contract expiry on cancel/refund | `draft/signed → expired` |
| `src/app/api/contracts/[id]/sign/route.ts:123` | signing | `→ signed`; `TAMPER_DETECTED` guard |
| `src/lib/bookings/booking-core.ts:1012-1015` | finalization | `→ finalized` |
| `src/app/api/vendors/payout-requests/route.ts:84` | payout queue | `status:"paid"` reads |
| `src/app/api/insurance/purchase/route.ts:105-109` | insurance flag | `hasInsurance false→true` CAS |
| `src/lib/status-labels.ts` | labels only (8 maps, consolidated) — including the historical note that "overdue" once leaked raw English (`status-labels.ts:4-5`) | not transitions |

**The `overdue` deadlock (EXTENDS the Round-3 label note with the structural root cause):** the sweep marks any past-`endDate` confirmed/active booking `overdue` within 30 s (`late-check.ts:33-66`). From `overdue`: `VALID_TRANSITIONS` has no key (`booking-core.ts:61-65` → `allowedTargets undefined` → 400 at `:645-652`); release rejects it (`:916-922` requires confirmed/active); cancel rejects it (`:743`). **The only exit from `overdue` is the admin refund** (`:1187`). Consequence: the late-fee deduction wired into release (`:958-964`, "connected here at last") is **reachable only inside the 30-second window before the next sweep tick** — for exactly the late bookings it was built for, the state machine locks them out of the path that charges the fee. Two modules disagree about the same state space, and nothing centralizes transitions, so nothing could have caught this in review.

Also inconsistent: `booking_update`-style notification triggers exist on the transition path (`booking-core.ts:692-703`) but `overdue` marking (`late-check.ts:63-66`) updates status **without** any in-app notification — only the first-pass email — so a renter watching the bookings list sees `overdue` appear with no bell event, while every other status change rings one.

`void`: zero matches in `src` (grep-verified) — the term exists only in audit vocabulary, not in code. `under_review` lives in dispute labels + dispute route only (`status-labels.ts` map, schema comment `schema.prisma:373`) — consistent, but stored as another unconstrained string.

---

## 4. Frontend State Graph, Data Flow & Rendering Architecture

### 4.1 The state graph (`src/app/page.tsx`)

Single owner of all shared client state: `session` (incl. `walletBalance`) `page.tsx:242`; `tab` `:246`; `dialogProduct` `:255`; `wishlistBusyId/wishlistPatch` `:256-261`; `dataRefreshKey` (the entire cross-view refresh bus) `:264`; `unread` badge `:265`; `cartCount` `:266`. Views are conditionally mounted (`renderableTab`, `:411-416`, JSX `:545-660`) — i.e., **every tab switch unmounts and refetches the whole view**; `dataRefreshKey` is threaded as `refreshKey` prop into bookings/cart/contracts/wallet/notifications/system/vendor views and re-triggers their load effects (verified pattern: `bookings-view.tsx:118-120` `useEffect(() => { load() }, [load, refreshKey])`).

Money-correct paths (balance propagates): ProductDialog payment → `handleBookingCreated(walletBalance)` (`page.tsx:375-378`); BookingsView → `onBalanceChange` (`:595-597`); WalletView → `onLoaded` (`:643-648`); cart count refresh wired to `refreshCartCount` on session/refreshKey (`:269-278`).

### 4.2 Stale-state / desync bugs (every one verified against the view's prop contract)

| # | Action | What updates | What stays stale | Evidence |
|---|---|---|---|---|
| S1 | Subscribe to a paid plan (`plans-view.tsx:84-91` → `/api/subscriptions/subscribe` debits wallet) | nothing outside PlansView | **header wallet badge, every other view** — PlansView's entire prop contract is `{session, onRequireLogin}` (`plans-view.tsx:31-34`; mount `page.tsx:650-651` passes nothing else); no `refreshKey` bump | header renders `session.walletBalance` `page.tsx:452-459` |
| S2 | Book a bundle (`bundles-view.tsx:134-148` → `/api/bundles/[id]/book` debits wallet) | nothing outside BundlesView | header wallet; dashboard; bookings when navigated later remount-fresh but header stays wrong until a wallet-tab visit | BundlesView props = `{onRequireLogin}` only (`page.tsx:588`) |
| S3 | Buy insurance / request paid service (`services-view.tsx:170` → wallet debit) | nothing outside ServicesView | header wallet, bookings, contracts | ServicesView props = `{session, onRequireAuth}` (`page.tsx:619-624`) |
| S4 | Cart checkout (`cart-view.tsx:143` → `/api/bookings/cart` POST creates bookings + debits) | tab switch to bookings (`page.tsx:604-607`) | **header wallet balance** — CartView has `onCartCountChange` but no balance callback (`page.tsx:601-609`); balance corrects only when wallet tab later mounts | contrast with ProductDialog path which does pass balance |
| S5 | Server-side notifications (late sweep `late-check.ts:98-105`, renewals `booking-core.ts:578-589`, release/cancel `:336-347,850-861,1100-1112,1233-1242`) arrive while user sits on any tab | nothing | **unread badge frozen** — `unread` changes only inside NotificationsView via `onUnreadChange` (`page.tsx:653-658`); no polling, no socket | badge render `page.tsx:527-531` |
| S6 | Background `overdue` marking | booking row in DB | bookings list of a user currently viewing it — no refetch until tab re-entry or a `dataRefreshKey` bump from an unrelated action | sweep is server-side; no push channel exists |
| S7 | SystemView re-derives identity independently | its own state | dual source of truth with the shell: SystemView fetches `/api/auth/session` itself (`system-view.tsx:346`) although `page.tsx` already holds `session` — a role change reflected in one, not the other, until refetch | shell passes only `refreshKey` to SystemView (`page.tsx:660`) |

### 4.3 Re-render hotspots, duplicate fetches, races

- **Only `catalog-view.tsx` has an `AbortController`** (3 uses: `catalog-view.tsx:47,56-57,81`). Every other view's fetches race: rapid tab A→B→A leaves an in-flight response from the first mount to resolve against the remounted instance; within-bookings-view, filter/refreshKey churn re-runs `load()` (`bookings-view.tsx:118-120`) with no cancellation, and its separate returns fetch (`:806-816`) can interleave out of order. `apiGet` swallows `AbortError` by design (`api-client.ts` comment + catalog note `catalog-view.tsx:65`) — so the abort pattern is one copy-paste away everywhere; it exists in one place.
- **system-view.tsx fan-out**: four effects fetch `/api/system?audit=1` (`:56`), `/api/auth/session` (`:346`), four analytics endpoints in one `Promise`-less parallel block (`:415-418`), and the intelligence report (`:447`) — five independent round-trips per mount, none abortable, all refired on `refreshKey`.
- **Duplicate wallet fetches**: page shell holds `session.walletBalance`; WalletView refetches `/api/wallet` and echoes it back via `onLoaded`; BookingsView also fetches `/api/wallet` (`bookings-view.tsx:124`). Three owners of one number, reconciled only by tab choreography — which S1–S4 break.
- **Optimistic updates**: absent everywhere; wishlist is the closest (patch state applied on response, `page.tsx:357-361`) but no rollback convention exists for the money actions — failure leaves buttons enabled with the old numbers, which is *safe* but means every action is a full refetch latency away from feedback.

### 4.4 What SPA → URL-driven App Router actually touches

Current reality: 20 tabs enumerated in one array (`page.tsx:168-217`), zero URL state (no `?tab=`), role gating derived from `visibleTabsFor` (`:229-239`) + `renderableTab` fallback (`:411-416`); all views `dynamic(ssr:false)` (`:61-166`); session/refresh flows are prop drills with 12 callback props on ProductDialog alone (`:719-737`).

The refactor surface, concretely: (1) one route folder per tab under `src/app/(app)/` reusing the shell as a shared `layout.tsx` — mechanical for 20 views, but each view's prop contract (e.g., `bookings-view` needs `user`, `onBalanceChange`, `onRequireRefresh`) must become a **client context provider** (`SessionProvider` + `RefreshBus`), replacing `dataRefreshKey` with either a versioned store or `router.refresh`; (2) `AuthDialog`'s `onAuthenticated` flow (`page.tsx:336-341`) becomes context mutation + navigation; (3) the role gate `renderableTab` becomes middleware/layout-level redirect; (4) SEO/SSR gains apply only to catalog/cms/blog/guides — the six public tabs — since the other 14 are auth-gated anyway; (5) trade-offs: instant tab switches (current, zero network) become real navigations (mitigated by prefetch), and the 12 Prop-drilled callbacks + 4 stale-balance bugs (S1–S4) must be fixed *first* or the URL architecture inherits them. Difficulty: moderate-large, ~23 files (`page.tsx` + 20 views + api-client consumers unchanged); the prerequisite is §4.2's state unification, not the router itself.

---

## 5. Failure Modes, Observability & Async Architecture

### 5.1 Logging census & gaps

- Total `console.*` in `src/`: **11** (6 are `logger.ts`'s own internals; 3 in `instrumentation.ts:15,28,37`; stray route-level: `wallet/resolve-recipient`, 4 auth routes ×1). The migration to `logger.*` claimed in `logger.ts:3-7` ("~120 catch blocks migrated, ZERO console.error in api/**") is grep-verified true for raw console.
- **`logger.ts` suppresses `info` and `warn` in production** (`MIN_LEVEL = 'error'`, `logger.ts:21`): every scheduler summary (`scheduler.ts:29-33,46-50`), every startup warning (`startup-checks.ts:86-88`), and every best-effort context line is **invisible in production logs**. `logger.info` routes through `console.warn` (`logger.ts:58`) — a workaround that changes stream but not level gating. Sweep health in prod is therefore unobservable except via `/api/health`.
- **No request/correlation IDs anywhere**: `formatMessage` (`logger.ts:27-32`) has timestamp+level+context+meta only; no middleware assigns an id; a webhook failure and the booking it touched cannot be correlated across log lines. No error-taxonomy enum (§2.3); failures are Arabic prose strings.
- Money-path failure audit trail: failures *are* persisted for email (`EmailLog.status/error`, `email-outbox.ts:80-93`) — good; but failed webhook processing, failed revenue writes, and failed trust recomputes leave **no DB trace** (log-only, and info-level ones invisible in prod).

### 5.2 Scheduler & background sweeps (`scheduler.ts` + `late-check.ts` + `renewal-sweep.ts`)

- **Bootstrap**: root `instrumentation.ts:32-35` starts both sweeps once, guarded against hot-reload double-start via `globalThis` timer (`scheduler.ts:22`) and build-phase (`:21`). Verified the file lives at repo root (`./instrumentation.ts`), not `src/`.
- **Overlap locking: none at the tick level.** `setInterval` 30 s (`scheduler.ts:10,24`) will fire while a previous `runLateCheck` is still executing if that pass exceeds 30 s (candidate scan + per-booking email CAS + notification writes). The sweeps have *semantic* idempotence (CAS on status `late-check.ts:63-70`; uniqueness on renewals `booking-core.ts:475-486,561-573`), so the money is safe — but the **warning email has a TOCTOU**: two overlapping passes can both observe `alreadyWarned === false` (`late-check.ts:79-83`) before either writes `EmailLog`, sending the one-time warning twice (guarded only by the same-tick sequencing, not by a unique constraint on `(bookingId, kind)` — `EmailLog` has no unique, `schema.prisma:617-633`).
- **Crash mid-sweep**: safe — each booking is an independent try/catch (`late-check.ts:108-111`), status CAS prevents half-states, and missed ticks self-heal because every pass is a full-table re-scan of `status in (confirmed, active, overdue)` — there is no cursor to lose. Documented single-instance deployment assumption (`startup-checks.ts:68-80`) is what prevents cross-process double-sweep.
- **Timezone drift**: day boundaries computed in UTC — `new Date().toISOString().slice(0,10)` (`booking-core.ts:511-512`, `renewal-sweep.ts:24-28`) — against Algiers (UTC+1) user dates stored as `YYYY-MM-DD` strings: between 00:00–01:00 local, "today" is yesterday's date, shifting renewal windows and `daysLateFrom` floor by one boundary hour daily. The mismatch is stable, never crashy, and silently off-by-one at exactly one hour per day.
- **Missed-tick catch-up**: renewal sweep uses `take: 50` (`renewal-sweep.ts:53`) — with >50 due renewals the remainder is silently deferred (no log when truncated; the `summary.scanned` count makes it *inferable* but nothing alerts). Late sweep has no take-limit.
- **Sweep failure observability**: errors logged and counted (`summary.errors`), but with prod MIN_LEVEL=error only the `logger.error` lines survive; the positive-signal summaries (`scheduler.ts:28-34`) vanish.

### 5.3 Side-effect placement map — inside vs outside `db.$transaction`

| Operation | Inside tx | Outside tx (best-effort) | Silent-inconsistency risk |
|---|---|---|---|
| Wallet charge (`booking-core.ts:250-332`) | CAS claim, balance decrement, Payment, Transaction ×2, renter-fee Transaction+PlatformRevenue | notification (`:336-347`), `ensureContract` (`:350`) | **confirmed booking can exist with no contract draft** if ensureContract fails (logged only); notification loss is benign |
| Cancel (`:773-846`) | CAS, contract expiry, payment flip, refund record, wallet credit, journal | notification (`:849-862`) | benign |
| Release (`:971-1097`) | CAS, contract finalize, deposit credit, late-fee journal+revenue, PayoutRecord, commission revenue | notification (`:1100-1112`), trust recompute (`:1122-1125`) | trust score can lag the completed booking forever if recompute throws (returns null, `trust-score.ts:143-149`) |
| Admin refund (`:1183-1230`) | CAS, payment flip, contract expiry, wallet credit, journal, refund record | notification (`:1233-1242`) | benign |
| Gateway settle (`settle.ts:43-99`) | CAS, balance credit, DEPOSIT journal | notification (`:114-125`) | benign |
| Renewal (`:538-576`) | booking create (P2002-guarded) | `ensureContract` (`:576`), notification (`.catch(() => null)` — **fully silent**, `:589`) | renewal cycle can exist with no contract and no trace |
| Webhook confirm (`webhook/route.ts:138-164`) | booking CAS + escrow | notification (`:191-202`) | benign |
| Bundle book (`bundles/[id]/book/route.ts:114-157`) | CAS, balance, journal | notification (`:180-190`) | benign |
| Subscribe (`subscriptions/subscribe/route.ts:68-104`) | balance, UserSubscription, journal | **PlatformRevenue (`:107-115`)**, notification | **paid subscription with unbooked platform income** if crash/restart between commit and revenue write |
| Insurance purchase (`insurance/purchase/route.ts:92-142`) | CAS `hasInsurance`, balance, Payment, journal | **PlatformRevenue (`:159-167`)**, notification (`:145-156`) | same revenue-loss window |
| Late sweep (`late-check.ts:63-106`) | CAS status (no tx) | EmailLog + queueEmail + notification (per-booking try/catch) | double-warning TOCTOU (§5.2); notification insert uses `userId ?? ''` (`:100`) — empty-string FK write on null-owner bookings |

The pattern is *deliberate* and documented ("notification is not money", AGENTS.md policy cited at every site) — but `PlatformRevenue` **is** money, and in two routes it is treated with the notification policy. That inconsistency, not the notification policy itself, is the defect.

---

## 6. Testing Architecture & Safe Refactoring Velocity

### 6.1 Why 39 tests are all live-server E2E (count verified: golden-path 15 + recurring-rental 11 + security-csrf 9 + concurrency-escrow 4 = 39)

The coupling that forbids fast in-process tests is **architectural, not cultural**:

1. The invariants are fused to the transaction closure. The CAS-claim → balance → journal → ledger sequences live inside `db.$transaction(async (tx) => …)` callbacks (`booking-core.ts:250,773,971,1183`; `settle.ts:43`) — the *interesting* logic (claim, double-spend refusal, refund math under races) is not callable without a DB.
2. The state machine is not a value. `VALID_TRANSITIONS` is a module-local `const` consumed inline (`booking-core.ts:61-65,645`) — you cannot assert "overdue has no exits" without booting the whole booking core against a DB, which is exactly how the §3.3 deadlock survived.
3. The harness is contract-shaped, not unit-shaped: `tests/helpers.ts:8-12` states the philosophy ("hits the live server on :3000, no mocks/stubs, real DB, real sessions, real escrow"), with `x-rl-bypass` header (`helpers.ts:26-28`) and manual cookie management — every test pays server boot + `self-heal` + `db push` (`scripts/test-e2e.sh:24-45`), hence seconds-per-test and a natural ceiling on case coverage (39 tests for ~102 routes and 42 models).
4. Pure seams that exist are untested directly: `escrow.ts` (143 lines of pure money math — deposit, refund policy, late fee, commission splits) has **no direct unit test**; its behavior is only exercised through the E2E paths.

### 6.2 `scripts/` full audit (10 files)

| Script | Status | Notes |
|---|---|---|
| `self-heal.sh` | **working** | .env + dev-secret restore, guarded reseed behind `/tmp` lock (`:31-40`); chained into `bun run dev`. Note: dev-only `NEXTAUTH_SECRET` is committed in the script (`:21`) — acceptable as dev-secret, must never become prod. Its header honestly records the PG section was removed (`:5-7`) |
| `test-e2e.sh` | **working** | boots server if needed, 60 s health wait, kills only what it started (`:35-58`) |
| `seed-wipe.ts` | **working** | ordered `deleteMany` across all 42-model children (`:4-30+`) — includes the dead `ledgerEntry` table, proving it exists empty |
| `orphan-audit.mjs` | **working** | import-graph connectivity audit from real entrypoints (`:1-11`) — the repo's only architecture test |
| `db-groundtruth.mjs` | **broken/drifted** | queries `services` table (`:10`) which **does not exist in the schema** (42 models, no `Service`), and counts `ledger_entries` (`:9`) which is always empty — it validates a schema from a previous era |
| `research-github-official.mjs` / `research-global-apps.mjs` / `research-v8-next-depths.mjs` | **dead weight (one-shot archives)** | web-search dumps into `docs/production-plan/research-v*/`; historical research, not dev tooling; harmless but should move out of `scripts/` |
| `generate-seed-images.mjs` | **working (dev-only)** | AI-generates seed PNGs into `public/images/seed/` |
| `localize-seed-images.mjs` | **working (one-shot, destructive-ish)** | rewrites `prisma/seed.ts` image URLs picsum→local; already applied, re-running is a no-op risk |

Missing developer tooling for safe schema/money refactors: no `prisma migrate` baseline (§1.7-5); no ledger-reconciliation script (sum journal vs balance); no invariant checker (e.g., every `held` booking has exactly one held Payment); no contract-hash verification tooling; no seed→schema drift test (the `db-groundtruth` drift shows exactly this failure mode).

### 6.3 Exact seam extractions that unlock millisecond-fast tests (no runtime behavior change)

1. **Transition table → exported pure value**: move `VALID_TRANSITIONS` (`booking-core.ts:61-65`) to a `state-machines.ts` with gates (`canRelease(status, escrowStatus)`, `canCancel(status)` mirroring `:743`, `:916-922`). Unlocks: property tests proving sweep-writable states are release/cancel-reachable — the exact check that would have caught §3.3.
2. **escrow.ts as-is + direct tests**: already pure (`escrow.ts:1-143`); needs zero extraction, only `*.test.ts` files (deposit override rule `:28-35`, refund policy table `:80-99`, late-fee cap `:62-75`, split arithmetic `:127-142`).
3. **Contract terms → snapshot tests**: `contract-terms.ts` + `computeContractHash` are pure (`booking-core.ts:37-40` imports); pin hash stability against Arabic text changes.
4. **`postMoneyEvent(tx, event)` seam**: one function owning balance+Transaction+PlatformRevenue writes (replacing the 14 sites of §3.2) — testable with a Prisma transaction-mock or (better) against the test DB in microseconds via `db.$transaction` alone, no HTTP, no server. This seam is also Phase A of the roadmap.
5. **`upload-guard.ts` phash/popcount** (`kyc/upload-guard.ts:48` notes the BigInt-free Hamming implementation) — pure image math, directly unit-testable.
6. **`keyed-lock.ts`** — 27 lines of pure concurrency; property-test ordering/exception-safety without a server (`keyed-lock.ts:12-26`).
7. **`dzd.ts` / `phone.ts` / `date.ts`** — pure formatters, zero-cost tests; `shiftDate` (`date.ts`) is the function the renewal sweep depends on for calendar math.

---

## Closing Blueprint — Prioritized Architectural Refactoring Order (Build-Phase Roadmap, zero scope-cutting)

Ordered strictly by dependency: each phase makes the next one safe to build on top.

### Phase A — Make money provable and states legible (the load-bearing refactor)
Everything else builds on these two invariants.
1. Introduce the account/ledger event model (§3.2): `Account` + `LedgerEntry` activation behind a single `postMoneyEvent(tx, …)`; migrate the 14 balance-write sites (`booking-core.ts:273,832,1022,1204`; `settle.ts:78`; `bundles/[id]/book/route.ts:125`; `admin/users/[id]/route.ts:158`; `subscriptions/subscribe/route.ts:79`; `wallet/transfer/route.ts:96,100`; `insurance/purchase/route.ts:114`; `wallet/withdraw/route.ts:64`) to call it. Keep `Transaction` as projection.
2. Move `PlatformRevenue` writes inside their transactions (`insurance/purchase/route.ts:159-167` → into `:92` block; `subscriptions/subscribe/route.ts:107-115` → into `:68` block).
3. Extract `state-machines.ts`: booking transitions + gates (§6.3-1), contract states, then make `late-check.ts:65` write through it so `overdue` gains legal exits (release/cancel re-entry rules) — closing the §3.3 deadlock.
4. Add the two missing DB constraints that the above assumes: `Contract @@unique([bookingId])` (or partial-unique on active contracts) closing the `ensureContract` TOCTOU (`booking-core.ts:145-149`), and `Payment @@index([providerPaymentId])` (+ unique if Chargily ids are globally unique) for the webhook hot path (`webhook/route.ts:73`).
Files: `prisma/schema.prisma`, `booking-core.ts`, `settle.ts`, `late-check.ts`, new `state-machines.ts`, `money-events.ts`, the 10 money routes above.

### Phase B — Schema integrity sweep (safe only after A, because A changes the write paths)
1. FK completion for financial rows: `Payment.userId/bookingId`, `RefundRecord.*`, `PayoutRecord.*`, `PlatformRevenue.bookingId`, `EmailLog.*` get real relations with **`SetNull`/`Restrict` policies chosen to preserve history** (per §1.3).
2. Flip history-destroying cascades: `ActivityLog`, `Transaction`, `IdentityVerification`, `KybVerification` user-deletes to `Restrict` (or soft-delete at the User level), per §1.3.
3. Index the hot paths of §1.2: composite `(userId, createdAt)` on Transaction/Booking/Notification `(userId, isRead)`, `(productId, status)` on Review, `(status, escrowStatus)` + `endDate` on Booking, `Vendor.userId`, `Contract.bookingId`, `ActivityLog (userId, createdAt)`.
4. Tame the JSON columns where query pressure exists first (`Booking.extraServices`, `Dispute.evidenceUrls`, `KybVerification.documents`) into child tables; leave display-only blobs.
5. String→enum ceremony: introduce TS const-union registries (extending `status-labels.ts` + `roles.ts` pattern) for the §1.6 list; Prisma enums land naturally at the Phase-D Postgres cutover.
Files: `prisma/schema.prisma`, `db push`, `seed-wipe.ts` ordering, view/route type imports.

### Phase C — Unify the frontend truth (depends on A's ledger for reliable balances)
1. Kill S1–S4: one `useWallet()`/context owned by the shell; Plans/Bundles/Services/Cart money actions update it (props at `page.tsx:588,601-609,619-624,650-651`).
2. Give `unread` a poller or derive it from a lightweight `GET /api/notifications?count=1` on `refreshKey` + interval (S5), and let sweep/status changes surface through it (S6).
3. Propagate the catalog's AbortController pattern (`catalog-view.tsx:47-81`) into `bookings-view`, `system-view`, `wallet-view`, `disputes-view`; collapse SystemView's five-effect fan-out (`system-view.tsx:56,346,415-418,447`) into one keyed loader and drop its private `/api/auth/session` fetch (S7).
4. *Then* the URL-driven App Router migration per §4.4 (context provider replaces prop drilling; 20 route folders; public tabs gain SSR).
Files: `page.tsx`, `plans-view`, `bundles-view`, `services-view`, `cart-view`, `notifications-view`, `system-view`, `bookings-view`, `wallet-view`, `disputes-view`, new context providers, 20 route folders.

### Phase D — Operational hardening & platform portability (depends on A–C being stable)
1. Logger: raise prod floor for `scheduler/*` + `startup` contexts (or route sweep summaries to a persisted `SweepLog`), add request/correlation-id middleware feeding `logger` meta (§5.1).
2. Sweep hygiene: overlap guard (skip tick if previous promise unresolved) at `scheduler.ts:24-38`; unique `(bookingId, kind)` on `EmailLog` for the warning TOCTOU (§5.2); log truncation when `take: 50` clips (`renewal-sweep.ts:53`); one local-timezone policy for day math (`booking-core.ts:511-512`, `renewal-sweep.ts:24-28` vs Africa/Algiers).
3. Testing velocity: add the §6.3 unit/property suites (state-machines, escrow, locks, contract hash, dzd/phone/date) — they become the regression net that Phase A–C refactors run on.
4. Postgres readiness as a *tracked* migration, not a comment: gate `ensureSqliteHardening` on provider (`db.ts:23-28`), switch `contains` searches to case-insensitive mode explicitly (`catalog/route.ts:26-28`, `admin/users/route.ts:26-29`, `artisans/route.ts:40-44`), widen money `Int`→`BigInt`/`Decimal`, `prisma migrate` baseline, and only then re-evaluate multi-instance (in-memory OTP/rate-limit/keyed-lock state per `startup-checks.ts:68-80` must move to shared storage first).
5. Housekeeping: retire/rewrite `db-groundtruth.mjs` against the real schema (`services` table ghost, `:9-10`), archive the three `research-*.mjs` scripts, add a ledger-reconciliation and invariant-check script (held-booking↔held-payment pairing).
Files: `logger.ts`, `scheduler.ts`, `late-check.ts`, `email-outbox` schema, `db.ts`, catalog/admin/artisans routes, schema money columns, `prisma/migrations/*`, `scripts/*`.

**Sequencing logic in one line**: A makes money and states trustworthy → B encodes that trust into the schema → C makes the UI consume one truth → D makes the truth observable, fast to verify, and portable.

---

*End of ROUND 4. Baseline `main @ db48ca7`. All findings grep/read-verified with file:line; nothing modified except this report.*
