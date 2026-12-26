# DEEP_INTERNALS_AUDIT.md — ROUND 2: High-Stakes Internals Forensic Deep Dive

**Repo:** Mirxou/ReadyRent_Gala (STANDARD) — local `main @ b1e58ca` (clean tree; `f342201` Round-1 commit verified as ancestor via `git merge-base --is-ancestor`).
**Method:** read-only; every finding cites `file:line` with quoted logic. Severity: CRITICAL / HIGH / MEDIUM / LOW. Anything not statically provable is `UNVERIFIED`. No secrets or user data printed.
**Scope:** 8 targeted deep dives + Go/No-Go scorecard. No Round-1 inventory repeated.

---

## 1. Financial, Wallet, Escrow & Ledger Math

### 1.1 Money-flow table (source → unit → tables written)

| Flow | Amount source | Unit | Tables written |
|---|---|---|---|
| Card topup (Chargily) | server-side `Payment.amount` set at `/api/wallet/topup` from validated body (src/app/api/wallet/topup/route.ts:58-66), credited in `settlePaymentToWallet` (src/lib/payments/settle.ts:76-91) | DZD **integer** (`Number.isInteger` guard, topup/route.ts:30) | `Payment` (pending→completed), `User.walletBalance` (+), `Transaction(DEPOSIT)` |
| Card booking payment | server-side `safeAmount = booking.totalPrice + depositHeld` (src/app/api/payments/chargily/checkout/route.ts:90) | DZD int | `Payment` (pending→completed, escrowStatus held), `Booking` (pending→confirmed), `Transaction(EXPENDITURE + ESCROW_HELD)` (src/app/api/payments/webhook/route.ts:141-182) |
| Wallet booking payment | `rent + deposit + renterFeeShare` computed server-side (src/lib/bookings/booking-core.ts:224-241) | DZD int | `Booking` claim, `User.walletBalance` (−), `Payment(wallet/completed/held)`, `Transaction(EXPENDITURE + ESCROW_HELD [+ EXPENDITURE fee])`, `PlatformRevenue` if renter fee share (booking-core.ts:288-329) |
| Cancel refund | `policy.refundAmount (rent%) + depositHeld` (booking-core.ts:761-767) | DZD int | `Booking(cancelled/refunded)`, `Contract→expired`, `Payment(refunded)`, `Transaction(ESCROW_REFUNDED + INCOME)`, `RefundRecord(completed, wallet_credit)`, `User.walletBalance` (+) (booking-core.ts:777-846) |
| Release escrow | `vendorNet = totalPrice − vendorCommissionDue`; `depositRefund = depositHeld − lateFee` (booking-core.ts:949-964) | DZD int | `Booking(completed/released)`, `Payment(released)`, `Transaction(ESCROW_RELEASED + INCOME[deposit] [+EXPENDITURE lateFee])`, `PlatformRevenue(late_fee + commission)`, `PayoutRecord(pending_payout)`, `Contract→finalized`, `User.walletBalance` (+deposit) (booking-core.ts:976-1097) |
| Admin refund | `refundAmount = payment.amount` full (booking-core.ts:1180) | DZD int | `Booking(cancelled/refunded)`, `Payment(refunded)`, `Transaction(ESCROW_REFUNDED)`, `RefundRecord(completed)`, `User.walletBalance` (+) (booking-core.ts:1186-1230) |
| P2P transfer | client body `amount`, integer 1..10 000 (src/app/api/wallet/transfer/route.ts:10,49) | DZD int | `User.walletBalance` (−/+), `Transaction(TRANSFER + INCOME)` (transfer/route.ts:94-119) |
| Withdraw (wallet) | client body, integer 1..50 000 (src/app/api/wallet/withdraw/route.ts:10,26) | DZD int | `User.walletBalance` (−), `Transaction(WITHDRAWAL)` (withdraw/route.ts:62-75) |
| Vendor payout request | client body, integer 1 000..1 000 000, KYC+KYB gated (src/app/api/vendors/payout-requests/route.ts:23-24,208-213) | DZD int | `PayoutRequest(pending)`; available recomputed inside tx from `PayoutRecord`−`PayoutRequest` aggregates (payout-requests/route.ts:225-258) |
| Admin payout decision | stored `payoutRequest.amount` (src/app/api/admin/payout-requests/[id]/route.ts:80-115) | DZD int | `PayoutRequest` status CAS only + `ActivityLog` + notification (**no money table touched — by design, external manual transfer**) |

**Unit check (Chargily):** code sends integer DZD (`amount: params.amount`, currency `dzd`, src/lib/payments/chargily.ts:63-65). SDK v2.1.0 types are `amount: number` with no unit comment; the official v2 docs (fetched live, `dev.chargily.com/pay-v2/api-reference/checkouts/create`) define `ParamField amount, type: integer, "The total amount of the checkout"` — **no centimes semantics**. The webhook amount guard compares like-for-like (`eventAmount !== payment.amount`, webhook/route.ts:92). Residual `UNVERIFIED`: provider-side min/max clamp behavior on a live checkout was not exercised (no live key in this environment).

### 1.2 Double-entry integrity: NOT double-entry

- A `LedgerEntry` model exists for double-entry — "Every financial operation creates at least 2 ledger entries: debit entry + credit entry = balanced transaction" (prisma/schema.prisma:477-497) — but a full-tree grep finds **zero writers and zero readers**: `rg "ledgerEntry|LedgerEntry" src` → no hits; `Transaction.ledgerEntries` never included.
- Balances are a **mutable column**: `walletBalance Int @default(0)` (schema.prisma:42), incremented/decremented directly (`walletBalance: { increment: payment.amount }`, settle.ts:76-80; `decrement: totalDue`, booking-core.ts:271-274).
- `Transaction` rows are one-sided annotations, and they **misreport in two places**:
  - Webhook booking payment writes `EXPENDITURE`/`ESCROW_HELD` with the full amount but the wallet is never debited (mirror-only, per comment webhook/route.ts:130 "مرآة الدفع من المحفظة — بلا خصم محفظة").
  - Cancellation writes `Transaction(ESCROW_REFUNDED, amount = payment.amount)` (booking-core.ts:802-810) while the actual wallet credit is only `refundAmount` = policy% of rent + deposit (booking-core.ts:829-843). For a 50% cancellation the ledger claims a full refund that did not happen, and the retained rent portion produces **no PlatformRevenue record** — money kept by the platform is invisible to the books. **HIGH** (accounting integrity, not theft).
- Schema comments claim cents but values are whole DZD: `amount Int // المبلغ بالسنتات (DZD)` (schema.prisma:514, 539, 564) — units drift inside the schema itself. **LOW**.
- `Transaction.hash` is `String?` — **not unique** (schema.prisma:470). The idempotency-looking hash in settle.ts:89 (`${source}_${paymentId}`) is a label only; the real guard is the status claim. **LOW** (label misleads auditors).

### 1.3 Concurrency & idempotency

**Strong (verified):**
- Single settlement path: `settlePaymentToWallet` claims via `tx.payment.updateMany({ where: { id: paymentId, status: "pending" }})` inside `db.$transaction` (settle.ts:43-61) — replays return `already_settled`. `RefundRecord` has `@@unique([bookingId, paymentId])` (schema.prisma:559-560) and `PayoutRecord` has `@@unique([bookingId])` (schema.prisma:576) as DB-level barriers.
- Release/cancel/admin-refund/pay all use atomic CAS claims (`updateMany where escrowStatus:"held" + status in [...]`, booking-core.ts:976-986, 777-790, 1186-1192, 255-261) with a raised tx budget (`TX_BUDGET maxWait 10s/timeout 20s`, booking-core.ts:49) and an in-process keyed lock (`createKeyedLock`, booking-core.ts:59; src/lib/keyed-lock.ts:12-27).
- Payout request double-spend: available balance recomputed **inside** the creation transaction (payout-requests/route.ts:225-243) — SQLite single-writer serializes the two aggregates.
- Admin payout transitions are guarded CAS: `ALLOWED_TRANSITIONS` + `updateMany({ where: { id, status: { in: [...] }}})` (admin/payout-requests/[id]/route.ts:31-35,106-122) — two admins → one winner, loser gets 409.
- Transfer/withdraw use conditional decrement `where: { id, walletBalance: { gte: amount } }` (transfer/route.ts:94-97; withdraw/route.ts:62-65) — Prisma raises P2025 → rollback on insufficient funds.

**Weak / flagged:**
- **Wallet pay-path decrement is NOT conditional**: `chargeBookingFromWalletInner` reads balance then unconditionally decrements (booking-core.ts:263-274) — unlike transfer/withdraw. Safety currently rests on SQLite deferred-transaction `SQLITE_BUSY_SNAPSHOT` aborts (a concurrent writer between read and write fails the whole tx rather than corrupting) — `UNVERIFIED` against all Prisma/SQLite versions; a failed tx surfaces as 500, not 402. Severity **MEDIUM** (robustness, not proven double-spend).
- **Booking creation double-booking across replicas is possible**: conflict check is count-then-create (booking-create.ts:236-252) protected only by an in-process product lock (booking-create.ts:129,417). The comment claims "الاستحواذ الذرّي عبر SQLite كاتب وحيد يحكم عبر النسخ" (booking-create.ts:127) — this is **incorrect for count-then-create**: single-writer serializes writes, it does not re-run the read. No unique constraint can express date ranges. Safe under the current single-container deployment (docker-compose.prod.yml has no replicas and startup-checks warns about it, src/lib/startup-checks.ts:68-80), broken the day a second replica exists. Severity **MEDIUM** (documented constraint + wrong comment).
- **Checkout has no per-booking idempotency**: two concurrent `POST /api/payments/chargily/checkout` for the same pending booking create two pending Payments (checkout/route.ts:100-109); if the user pays both, webhook claim logic settles only the first (`handlePaymentSuccess` claims `status: { not: "completed" }`), and the second charged amount has **no automatic refund path** (Chargily has no refund API per schema comments; nothing auto-credits the duplicate). Severity **MEDIUM**.
- **Out-of-order webhook**: `handlePaymentSuccess` claims with `status: { not: "completed" }` (webhook/route.ts:141-144) — a `paid` event arriving after a `failed` marker resurrects the payment to completed; conversely the failed/canceled branch overwrites a `completed` payment to `failed` because its condition is only `payment.status !== "failed"` (webhook/route.ts:105-112). Booking CAS limits the blast radius (booking stays confirmed), but the payment record and any subsequent reporting desync. Severity **LOW/MEDIUM**.
- **Partial failure**: card-charged-then-webhook-crash is recoverable — the whole settle is one transaction and Chargily redelivers webhooks; a payment whose `userId` is missing flips to `failed` **after** money was charged, with no reconciliation queue (settle.ts:69-73). Severity **MEDIUM** (orphaned card charge, no ops path).
- `PayoutRecord.status` starts `"pending_payout"` (booking-core.ts:1070) and **no route ever transitions it** (`rg "pending_payout" src` → single hit). Vendor "earned" is derived from `PayoutRecord status != failed` (payout-requests/route.ts:74-77), so arithmetic works, but a failed human transfer can never be marked `failed`/reversed — no admin route for PayoutRecord at all. Severity **MEDIUM**.
- **Wallet WITHDRAW has no fulfillment pipeline**: `POST /api/wallet/withdraw` debits the wallet and writes a `Transaction(WITHDRAWAL)` promising "معالجة تحويل يدوي خلال 48 ساعة" (withdraw/route.ts:71), but grep shows **zero admin routes reference WITHDRAWAL** and no queue/table tracks it — deducted user money has no operational path out or back. Severity **HIGH** (user funds stuck by design gap).

### 1.4 Fee / edge-case math

- Deposit: explicit product deposit overrides, else `ceil(30% × rentalBasis)` (src/lib/payments/escrow.ts:26-35). `countDays` = `ceil(diff/86400000)` min 1 (escrow.ts:38-41). Late fee 30%/day, capped at deposit held (escrow.ts:62-75). Refund policy 100/50/0% by hours (escrow.ts:80-99); `<24h` still `canCancel: true` with 0 refund — renter loses all rent but gets deposit back (booking-core.ts:765-767).
- Rounding: all integer DZD; `split` fee halves via `Math.round(serviceFee / 2)` and vendor share `fullCommission − Math.round(fullCommission/2)` (escrow.ts:127-142) — sum preserved (no cent drift possible in integers).
- Zero/negative/huge: amounts guarded integer>0 with caps (topup 500–100k, transfer ≤10k, withdraw ≤50k, payout 1k–1M); `Math.max(0, …)` on deposits/refunds; booking `totalPrice` unbounded by duration (see §2.2) — the only unbounded money input.

---

## 2. State Machines & Date Edge Cases

### 2.1 Booking/escrow/contract/dispute state map

- **Booking**: `VALID_TRANSITIONS = { pending:["confirmed"], confirmed:["active"], active:["completed"] }` (booking-core.ts:61-65). Manual `completed` blocked without escrow `released` (booking-core.ts:670-676); `confirmed/active` blocked without `held` (booking-core.ts:660-669) — P0-5 fix verified by test (tests/concurrency-escrow.test.ts:269). `cancelled` only via `/cancel` or admin refund; contract tamper sign blocked (see §2.4). Illegal transitions (cancel a completed booking — booking-core.ts:743-749; renew a pending/failed booking — booking-core.ts:495-506) are blocked. **GOOD**.
- **CRITICAL — the `overdue` deadlock**: the 30s scheduler sweep sets `status: 'overdue'` for held bookings past endDate (src/lib/bookings/late-check.ts:63-70), but:
  - release: `if (booking.status !== "confirmed" && booking.status !== "active") return 400` (booking-core.ts:916-922) — **overdue rejected**;
  - cancel: `["pending","confirmed","active"].includes(...)` (booking-core.ts:743) — **overdue rejected**;
  - transition: `VALID_TRANSITIONS["overdue"]` is undefined → 400 (booking-core.ts:645-652);
  - schema comment doesn't even list it: `status String @default("pending") // pending, confirmed, active, completed, cancelled` (schema.prisma:255).
  
  Net effect: any booking 1 day late is **stranded** — deposit and rent frozen; the only exit is the admin full refund (`status: { not: "completed" }` accepts overdue, booking-core.ts:1186-1189), which refunds the **renter in full and pays the vendor nothing**, making the advertised late-fee deduction (`computeAccruedLateFee` wired into releaseEscrowCore, booking-core.ts:961-964) **dead code for actual overdue bookings** — the email promise "بدأت غرامة التأخير تُحتسب… سيتم الخصم مباشرة من وديعتك" (late-check.ts:92-95) cannot be executed by any route. **CRITICAL**.
- **Contract**: `draft → signed` (renter only; sign route checks `contract.booking.userId !== user.id → 403`, src/app/api/contracts/[id]/sign/route.ts:74-79; drafts only, sign/route.ts:81-86) → `finalized` only via release (booking-core.ts:1012-1015) → `expired` on cancel/admin-refund (booking-core.ts:792-795, 1198-1201). Signing an already-cancelled contract impossible (cancel expires drafts/signed). **Vendor never signs** — `parties` vendor stays `signed:false` forever; بند 9 claims "يُقر الطرفان" (contract-terms.ts:80-82) while only the renter signature exists. Severity **MEDIUM** (legal claim vs implementation).
- **Dispute**: `filed → resolved` only via staff (`RESOLVABLE_STATUSES = ["filed","under_review","mediation","appealed"]`, src/app/api/disputes/[id]/resolve/route.ts:21) — but **no route creates `under_review`/`mediation`/`appealed`** except appeal (exists at src/app/api/disputes/[id]/appeal/route.ts) — `UNVERIFIED` whether appeal target states match. `resolution "approved"|"rejected"` changes **only status + messages** (resolve/route.ts:79-97) — **no money movement, no escrow interaction, no RefundRecord/PayoutRecord** despite بند 7 promising "يُحتجز المبلغ حتى يتم الفصل" (contract-terms.ts:70-72). The admin must separately run refund-escrow with no linkage. Severity **HIGH** (justice-promise gap).
- **Vendor cannot open a dispute**: creation requires the renter's own booking (`where: { id: bookingId, userId: user.id }`, src/app/api/disputes/route.ts:105-107) — a vendor with a damaged returned asset has no dispute entry point. Severity **MEDIUM/HIGH**.
- Duplicate-dispute guard missing: renter can file unlimited disputes on one booking (no existing-open check, disputes/route.ts:115-125; no rate limit on POST /api/disputes — `checkCreateRateLimit` absent). Severity **MEDIUM**.
- Dispute vote/flip race: `approvalCount + 1` is read-then-write without transaction (src/app/api/identity/route.ts:211-228) — concurrent voters can lose updates (stuck at 4/5). Severity **LOW/MEDIUM**.

### 2.2 Date handling

- Dates stored as ISO **strings** (`startDate String?`, schema.prisma:252-253) and compared lexicographically (`startDate: { lt: effectiveEndDate }`, booking-create.ts:240-242) — consistent for YYYY-MM-DD.
- Parsing is server-local midnight: `new Date(`${input.startDate}T00:00:00`)` (booking-create.ts:148,172) vs refund-policy parsing `new Date(startDate)` on a date-only string = **UTC midnight** (escrow.ts:87-88) — a 1h skew on an Africa/Algiers (UTC+1) host; harmless on a UTC Docker host. Severity **LOW**.
- Malformed dates: `"2026-13-99"` passes the shape regex but fails `isNaN(new Date(...))` (booking-create.ts:149) → 400. `endDate <= startDate` → 400 (booking-create.ts:173-179). Same-day booking allowed by design (countDays min 1; open boundaries for same-day handover, booking-create.ts:235-243).
- **Past dates are NOT blocked** — no `startDate >= today` check anywhere in booking-create (or PATCH, src/app/api/bookings/[id]/route.ts:213-239). Booking a past window succeeds; refund policy then reports `canCancel:false/0%` (escrow.ts:89-91). Severity **MEDIUM**.
- **No maximum duration bound** — `countDays` can be ~3.6M days (year 9999); `totalPrice = pricePerDay × days × quantity` scales linearly (booking-create.ts:264-265). INTEGER (SQLite i64) won't overflow realistically, but deposit/charges become absurd and conflict-check cost grows. Severity **MEDIUM**.
- PATCH reschedule silently drops insurance: `totalPrice = pricePerDay × days × qty` recomputed without the insurance fee while `hasInsurance` stays true (src/app/api/bookings/[id]/route.ts:242-259 vs booking-create.ts:294-297). Severity **LOW**.
- Quantity: create has no max (`quantity` any positive integer, booking-create.ts:135-138); PATCH caps 1–20 (bookings/[id]/route.ts:199-211) — inconsistent, unbounded create is user's-own-money so **LOW**.
- `parentBookingId @unique` (schema.prisma:273) + P2002 catch (booking-core.ts:561-572) — renewal cycle duplication blocked at DB level, verified by test (recurring-rental.test.ts:239).

### 2.3 Contract hash

`computeContractHash = sha256(bookingId + ":" + terms)` (src/lib/bookings/contract-terms.ts:88-95). Fields inside `terms`: parties (names/emails/phone), product name/description, dates, days, dailyPrice (derived), totalPrice, deposit — via `generateContractTerms` (contract-terms.ts:24-86). `generated_at` lives only in `snapshot`, not hashed (booking-core.ts:124-131).
- Post-hash mutation: the only booking-field mutation path (PATCH) is `status:"pending"`-CAS'd and **deletes+regenerates draft contracts** (bookings/[id]/route.ts:270-289) — a signed contract cannot be silently diverged from its hash by any route found. Sign re-verifies `recomputed !== contract.contractHash → 409 TAMPER_DETECTED` (sign/route.ts:89-100), verified by test (golden-path.test.ts:179).
- **Hash covers terms text, not booking columns**: if a future route mutated `Booking.totalPrice` after signing, the stored hash would not notice (hash is never re-derived from live booking data at release; release just finalizes with stored hash, booking-core.ts:1006-1015). Today no such mutation path exists; the guarantee is conditional. Severity **LOW** (structural note).

### 2.4 Null-ownership audit

- `Booking.userId String?` / `productId String?` (schema.prisma:248-249). `resolveBookingAccess` treats null userId as non-owner and requires staff or a resolvable vendor chain (src/lib/bookings/booking-access.ts:20-41) — no bypass found. Release explicitly rejects `!booking.userId` (booking-core.ts:923). Cancel/refund credit path guards `booking.userId!` inside the claim. Payment.settle rejects ownerless payments (settle.ts:69-73). Contract builder returns null without `booking.user` (booking-core.ts:78). **No null-ownership auth bypass found.**
- `Contract` sign: signer must equal `contract.booking.userId` (sign/route.ts:74) — null userId contract cannot be signed. **OK.**
- Residual: booking creation **does not prevent renting your own product** (no `product.vendor.userId === userId` check in booking-create.ts) — matters for §4 trust farming.

---

## 3. Auth, Session, Password, OAuth, OTP, CSRF

### 3.1 Passwords

- bcryptjs, **cost 12** at register (src/app/api/auth/register/route.ts:164) and phone-account creation (src/app/api/auth/phone/verify/route.ts:124-127), **cost 10** at reset/change (reset-password/route.ts:154; change-password/route.ts:26) — asymmetric but acceptable; salt handled by bcrypt. Comparison `bcrypt.compare` (login/route.ts:77) with a **dummy-hash timing equalizer** for unknown emails (login/route.ts:52-55) — good anti-enumeration-by-timing.
- Policy inconsistency: register requires only `length ≥ 8` (register/route.ts:72-77); reset/change additionally require letter+digit (reset-password/route.ts:83-94; change-password/route.ts:63-75). Severity **LOW**.

### 3.2 Sessions

- Opaque 256-bit token (`randomBytes(32).hex`, session.ts:41); DB stores **SHA-256 of token only** (session.ts:20-22,45-47) — DB-leak resistant. Cookie `sr_session`: httpOnly, sameSite lax, path /, `secure` in prod, 7 days (session.ts:92-100). Expired/inactive sessions lazily deleted (session.ts:75-80); startup purges expired sessions (instrumentation.ts:31-38).
- **Rotation/revocation**: new token per login/register/OAuth/OTP; logout deletes only the current session (logout/route.ts:14-19). Password **reset** revokes all sessions (`session.deleteMany`, reset-password/route.ts:160-175); password **change** revokes all others keeping current (change-password/route.ts:111-127). **Role-change (admin demote) does NOT revoke sessions** — role is read fresh per request via `SESSION_USER_SELECT` (session.ts:103-113), so demotion takes effect on next request; no admin action invalidates sessions, acceptable. **No server-side "logout everywhere"** for users; **no session cap / device list**. Multi-device: concurrent sessions all valid. Severity **LOW**.
- DB outage during session lookup → honest 503, not fake 401 (`SessionLookupError`, auth-gate.ts:20-31). Good.

### 3.3 Forgot / reset

- Token: 32-byte hex, TTL 1h, stored **bcrypt-hashed** inside `ActivityLog.action = reset_token:<hash>:<expiresMs>` (forgot-password/route.ts:91-103); single-use via `deleteMany` in the update transaction (reset-password/route.ts:166-172); generic-success anti-enumeration + per-email 3/h and per-IP 5/15m limits (forgot-password/route.ts:41-80).
- **HIGH — production reset is undeliverable**: "لا بنية بريد في التطبيق النشط … dev_token (الرمز الخام) بدل إرسالها بالبريد" (forgot-password/route.ts:29-33,111-116). The comment is **stale**: `lib/email-outbox.ts` + `lib/email.ts` (Resend) exist and work, but forgot-password **never calls queueEmail** — in production a reset token is generated and then **delivered to nobody**; password recovery is functionally dead while appearing healthy. Severity **HIGH** (functional + support burden), and the stale-comment drift is a documentation hazard.
- Candidates scan `take: 100` over the last hour (reset-password/route.ts:98-107) — >100 resets/hour platform-wide can strand older valid tokens. Severity **LOW**.
- `bcrypt.compare` over up-to-100 candidate hashes per attempt (reset-password/route.ts:111-142) — linear but rate-limited. OK.

### 3.4 Google OAuth

- Init: `state = randomBytes(24).hex`, httpOnly lax cookie 10 min (src/app/api/auth/google/route.ts:23-29,45). Callback: `state !== stateCookie → fail` (callback/route.ts:43-45); state cookie consumed after use (callback/route.ts:111); token exchange server-side with client secret (callback/route.ts:48-58). Code flow + PKCE absent (PKCE optional for confidential clients) — **LOW**.
- **`email_verified` is stored but never enforced**: `isVerified: profile.email_verified ?? false` only on `create` (callback/route.ts:95); `update: {}` on existing accounts (callback/route.ts:87) — an unverified-Google-email login is not blocked, and `isVerified` (the KYC flag!) is silently set true from `email_verified` at creation, conflating email-verification with identity-KYC. Severity **MEDIUM/HIGH** (trust semantics).
- **Silent account linking / takeover surface**: any Google account whose verified email matches an existing **local password account** logs straight in via `upsert where email` + session issuance (callback/route.ts:85-106) — no re-auth, no owner consent step. Practical exploitation needs a Google-verified email equal to the victim's (gmail = true owner; custom-domain = workspace domain-owner trick for victims registered on attackable domains). Severity **MEDIUM** with the workspace caveat.
- Google-created accounts get `passwordHash: randomBytes(32).toString("hex")` (callback/route.ts:93) — not a bcrypt string → `bcrypt.compare` rejects → password login for these accounts yields **500**, not 401 (login/route.ts:77,110-116). Cosmetic-but-real edge. Severity **LOW**.

### 3.5 Phone OTP

- 6-digit `crypto.randomInt(100000,1000000)` (src/app/api/auth/phone/send/route.ts:77); store in-memory `Map` (src/app/api/auth/phone/_otp-store.ts:25), TTL 10 min, **5 wrong attempts → code invalidated** (_otp-store.ts:60-65), single-use on success (_otp-store.ts:56-59), resend invalidates previous (issueOtp, _otp-store.ts:28-40). IP 5/15m + per-phone 3/10m send caps (send/route.ts:22-26,31-74). Verify rate 5/15m/IP (verify/route.ts:36-46).
- **HIGH — no SMS provider in production**: `dev_code` only outside production (send/route.ts:84-95); comment "سيُسلَّم لمزوّد SMS عند توصيله" — **no provider is wired anywhere** (grep: no twilio/sms client). Phone login is dead in production exactly like password reset. In dev, `dev_code` for ANY phone = takeover of any phone-bound account (dev-only). Severity **HIGH** (functional) / dev-only takeover.
- `entry.code === code` string compare (_otp-store.ts:56) — not constant-time; with 10^6 space + 5-attempt lockout + 10min TTL this is acceptable. Severity **LOW**.
- Restart wipes pending OTPs (in-memory) — pending flows die; documented A-STATE constraint (startup-checks.ts:68-80). Severity **LOW**.
- **Unverified phone binding**: `PATCH /api/auth/profile` lets any user set any free Algerian phone with **no OTP proof** (src/app/api/auth/profile/route.ts:141-206 — normalize + uniqueness only). No cross-account takeover (uniqueness blocks stealing an existing phone), but "phone-verified identity" claims and future SMS flows would trust an unproven number. Severity **MEDIUM**.

### 3.6 CSRF (`src/proxy.ts`, wired as Next 16 proxy)

- Guards all POST/PUT/PATCH/DELETE under `/api/*` when an `sr_session` cookie exists (proxy.ts:30,57-64). Origin present → host compare `new URL(origin).host === host` (proxy.ts:66-73); Referer fallback (76-80); `Sec-Fetch-Site cross-site → 403` (82-86); webhook exempt (HMAC instead, proxy.ts:33).
- **Documented pass-through holes**: request with cookies but **no Origin, no Referer, no Sec-Fetch-Site** passes (proxy.ts:88-91) — old browsers/some webviews/curl-with-cookie (stolen cookie is out of CSRF scope, correctly argued). Legacy browsers without Sec-Fetch-Site that strip Origin on cross-site form posts remain a narrow hole. Severity **LOW** (layered with SameSite=Lax).
- `host` comes from the client-controlled `Host` header (proxy.ts:66) — in-browser Host is trustworthy; DNS-rebinding gives origin==host match but the victim's cookie won't be on the attacker's hostname. Not exploitable. Severity **LOW**.
- **Login-CSRF**: login/register run without a session cookie → guard passes → attacker can silently log a victim into an attacker-controlled account (classic login-CSRF; no anti-CSRF token on auth POSTs). Severity **LOW/MEDIUM**.
- **GET-with-side-effects**: none found among GET routes audited (resolve-recipient, wallet GET, session GET are reads). **OK.**

---

## 4. KYC, KYB, Upload Guard, Trust Score, Sybil

### 4.1 Endpoints storing base64/data-URL images WITHOUT EXIF/GPS stripping

`verifyImageDocument` validates (sharp decode, polyglot, 40MP bomb, aHash — src/lib/kyc/upload-guard.ts:124-193) but **never strips metadata**, and every consumer stores the **original data URL verbatim**:

| Endpoint | Storage line | Content |
|---|---|---|
| `POST /api/identity/submit` | src/app/api/identity/submit/route.ts:229 `facePhoto: photoDataUrl, // data URL base64` | selfie/ID **photo with intact EXIF/GPS** |
| `POST /api/vendors/kyb` | src/app/api/vendors/kyb/route.ts:197 `type GuardedDoc = { kind; dataUrl; phash }` (docs JSON stored raw) | RC/NIF/address/rep-ID documents |
| `POST /api/disputes/[id]/evidence` | src/app/api/disputes/[id]/evidence/route.ts:137-150 `payload = JSON.stringify({ kind:"evidence", fileName, dataUrl, ... })` stored as message | photos/videos with EXIF |
| `POST /api/contracts/[id]/sign` | src/app/api/contracts/[id]/sign/route.ts:34-36,109 `drawnSignature: signatureImage` inside signature JSON | signature PNG (canvas — EXIF unlikely, still unstripped) |

Severity **HIGH** (GPS coordinates of ID photos leak to every viewer of the record — admin queue, dispute counterparties for evidence). Mitigating: KYC face photos are **not** shown to community voters (§4.3), evidence is view-gated by `resolveDisputeViewerRole` (evidence route 74-80).

### 4.2 VLM KYC (src/lib/kyc/vlm.ts)

- Model `glm-4.6v` via z-ai-web-dev-sdk `createVision`, single call, `VLM_TIMEOUT_MS = 45_000` race (vlm.ts:62-79), **no retry**, fail-safe `→ "review"` (vlm.ts:52-56,91-96). Cost cap = submit rate limit 3/h/user (src/lib/rate-limiter.ts:170-172) — bounded.
- Verdict derived from score only: `verdictFromScore(score)` with pass ≥70 / fail ≤40 (vlm.ts:24-25,143-149) — the model's own "verdict" string is ignored, blocking direct verdict injection. A crafted image/text can still influence the **score**; but VLM `pass` only reaches `community_review` (statusFromVerdict, vlm.ts:164-172) — approval additionally needs 5 verified votes (schema.prisma:867 `requiredApprovals Int @default(5)`), so prompt injection cannot force `approved` outright. Residual risk: batch-crafted images farming score ≥70 to skip manual review. Severity **MEDIUM**.
- Privacy prompt: "You must NEVER extract, read out, or transcribe personal identity numbers" (vlm.ts:32-33) — soft instruction only; `UNVERIFIED` compliance.

### 4.3 Community verification & blind voting

- Queue exposes **name + aiScore + counts only** — no facePhoto, to any visitor (optional session, src/app/api/identity/route.ts:52-64,114-121). Voters therefore vote **without seeing the photo** — the "5 verified users" identity gate is **blind**, i.e. not an identity check at all, purely a social graph event. Severity **HIGH** (the core KYC control is vacuous).
- Voters must be `isVerified` (identity/route.ts:182-187); unique per (verification, voter) (identity/route.ts:197-207); rate 30/min (rate-limiter.ts:175-177). **Sybil ring**: ≥5 colluding verified accounts approve unlimited new accounts (each approval mints another verified voter — identity/route.ts:214-221) → exponential ring growth; sole mitigations are the VLM gate (score<40 auto-reject) and the pHash duplicate signal forcing manual review (identity/submit/route.ts:186-209, take:500 recent scan). Severity **HIGH**.
- Withdrawal of a pending request deletes votes then the record (identity/submit/route.ts:60-66); rejected re-submission deletes prior votes (168-176) — no orphan votes. Re-submit churn allows farming community exposure but not trust directly. **OK.**

### 4.4 Trust score & Sybil farming (src/lib/trust-score.ts)

Formula: `verification(15 if isVerified) + min(vouches×3, 45) + round(avgRating/5×40 if any approved review) + min(completedBookings×2, 10)`, clamped 0–100 (trust-score.ts:108-124). Deterministic recompute is the only writer (trust-score.ts:133-150). Negative paths: **none** — disputes, overdue, cancellations never reduce the score. Severity **MEDIUM**.
- **Vouch farming**: sender must be verified (src/lib/vouch.ts:38-44), unique pair (`@@unique senderId_receiverId` + P2002, vouch.ts:67-82), 20 received cap (vouch.ts:14,59-66) → a 5-account ring farms 45 pts/target, and mints new verified voters (§4.3). Severity **HIGH** (combined with §4.3).
- **Self-booking farming**: booking-create has **no owner-rental block** (§2.4); a vendor renting own product: pays 10% commission + optional renter fee to move `completed` count (+2 pts, capped 10) — cheap but capped. Severity **LOW/MEDIUM**.
- Admin/derived permission invalidation: `isVerified`/`role` are re-read from DB on **every request** via `SESSION_USER_SELECT` (session.ts:103-113) — KYB approval (`Vendor.isVerified + kybStatus=verified`, per src/app/api/vendors/kyb/route.ts:20 comment) and identity approval take effect immediately; no cache to invalidate. **OK.**

---

## 5. AI Oracle & Outbox Email

### 5.1 Oracle (src/app/api/oracle/route.ts)

- Session required + IP limit 60/min + message caps (2000 chars, last 12) (oracle/route.ts:29-52). **No PII injected**: payload = SYSTEM_PROMPT + client messages only (oracle/route.ts:62-68) — no user/other-user data. Cost ceiling: no per-user daily cap (IP-only) — multi-account abuse possible within per-IP limits. Severity **LOW/MEDIUM**.
- System prompt sent as role **"assistant"**, not "system" (oracle/route.ts:64) — so it carries no system privilege; user messages can override it trivially (prompt injection → wrong claims, but no tools/data attached). Severity **LOW**.
- **SYSTEM_PROMPT vs code reality** (oracle/route.ts:7-16):
  1. "التوثيق ثنائي المرحلة (2FA)" — **FALSE**: `is2FaEnabled` is a stored flag displayed in the identity view (src/views/identity-view.tsx:371-379) with **no enrollment, no TOTP, no challenge anywhere** (`rg "is2FaEnabled" src` → display/identity only).
  2. "الأعضاء الموثقون (Elite) يتمتعون بمزايا أعلى" — **FALSE as stated**: no Elite tier exists; benefits attach to `isVerified` (vouch/vote/payout gates), and `trustTier` labels (trust-score.ts:42-48) are display-only.
  3. "التزكية… الأعضاء ذوو الثقة العالية يزكّون غيرهم" — **INACCURATE**: vouching requires `isVerified`, not high trust score (vouch.ts:38-44).
  4. "توثيق الهوية عبر تصويت مجتمعي من 5 موثّقين" — matches code but is **vacuous in practice** (blind voting, §4.3).
  5. "ميثاق العدالة المستقل" — overstates: disputes are admin-resolved with no money execution (§2.1).
  6. Wallet/escrow/DZD claims — match implementation.

### 5.2 Email outbox (src/lib/email-outbox.ts + src/lib/email.ts)

- Persist-then-send: `EmailLog(status queued)` → Resend → `sent`/`failed` + error (email-outbox.ts:50-95). No key → honest `not_configured` (email.ts:16-26,40-43). **No retry loop, no requeue worker, no replay route**: `rg "emailLog" src/app/api` → **zero hits**; the contract comment "outbox-tab / admin can replay or inspect any message later" (email-outbox.ts:7-8) is **unimplemented**. Severity **MEDIUM** (failed LATE_WARNING emails invisible; combined with §1.3 withdrawal/§3.3 reset this is the whole email surface).
- **HTML injection**: `renderEmailHtml` interpolates `${title}`/`${bodyHtml}` raw (email-outbox.ts:98-106); the single real caller injects `booking.productName` unescaped into HTML and subject (src/lib/bookings/late-check.ts:89-95). `productName` is vendor-controlled (`product.nameAr ?? name`, booking-core.ts:112; booking-create.ts:325) → **stored HTML injection into transactional email**. Severity **MEDIUM**.
- Dead surface: `EmailKind` enumerates PAYMENT_RECEIPT / MERCHANT_ORDER_ALERT / ESCROW_RELEASED / REVIEW_INVITE / PAYOUT_* (email-outbox.ts:15-25) — **only LATE_WARNING is ever queued** (`rg queueEmail src` → single caller). Severity **LOW** (drift).

---

## 6. Frontend SPA Routing, SEO, Performance, RTL

- **Navigation is pure React state**: `const [tab, setTab] = useState<Tab>("catalog")` (src/app/page.tsx:246); full-tree grep of page.tsx finds **no history.pushState, no popstate, no URLSearchParams, no window.location**. Consequences (all verified by absence):
  - Browser Back/Forward leaves the app entirely; refresh resets to role-home (`homeTabFor`, page.tsx:298,330,339).
  - **Deep-linking/sharing a product, booking, contract: impossible** — there is exactly one public URL (`/`).
  - **SEO/social reality**: single static `<title>`/description from `src/app/layout.tsx:7-19`; **no per-product title, no og:image, no canonical, no dynamic metadata** — Google indexes one generic page; WhatsApp/Instagram previews show the homepage card only. Severity **HIGH** for an acquisition-driven marketplace.
- Boot: 15s session-timeout → guest mode with honest notice (page.tsx:289-313); catalog renders without session. Lazy views via `dynamic(ssr:false)` to cut the former 6.2MB initial bundle (page.tsx:41-100). No double-boot fetches found (session → cart only when session, page.tsx:270-280).
- **No error boundaries**: no `error.tsx`, no `global-error.tsx`, no `ErrorBoundary` component anywhere (`ls src/app` → api, favicon.ico, fonts.css, globals.css, layout.tsx, page.tsx; `rg ErrorBoundary` → none). A render crash in any lazy view = blank screen with no recovery. Severity **MEDIUM/HIGH** for a 30-view SPA.
- **No Service Worker / offline**: PWA deliberately removed — "withSerwistInit removed — PWA/offline was deliberately dropped" (next.config.ts:3-4); `rg serwist|serviceWorker|IndexedDB` → none. The audit question about offline-queue booking races is **NOT_IMPLEMENTED** — no race risk exists because no offline queue exists.
- RTL: `<html lang="ar" dir="rtl">` (layout.tsx:32-34); money via single formatter `formatDZD` → `toLocaleString("ar-DZ") + " دج"` (src/lib/dzd.ts:15-18 — Latin digits, Algerian convention, noted in-file as ICU-dependent). Dates rendered from stored ISO strings. **Consistent.**
- Sticky footer: `min-h-screen flex-col` root + `footer mt-auto` (page.tsx:419,664) — implemented per spec.

---

## 7. Forensic Audit of the Tests (tests/*.ts — read, NOT executed)

| File | Tests | Nature of assertions |
|---|---|---|
| golden-path.test.ts (276 lines) | 15 | **Strong**: exact math (`quote.charge === rent + deposit`, :90), exact balances (`walletBalance === amount`, :133; `walletBeforePay - quote.charge`, :170), double-confirm 409 (:137-153), double-pay 400 (:174), double-release 400 (:242), full ledger-entry presence (:247), contract hash integrity (:179). |
| concurrency-escrow.test.ts (318) | 4 | **Strong**: 5-way parallel release → one winner/one payout/one commission (:121), 5-way pay → one debit/one held payment (:163), cancel-after-release → 409 no double refund (:229), P0-5 pay-skip impossible (:269). |
| recurring-rental.test.ts (353) | 11 | **Strong**: deterministic cycle quote (:140), renewal wallet math (:209), RENEWAL_EXISTS 409 (:239), cross-user renew 403 (:267), release deposit return (:280), payout formula match (:293), role/session gates (:342,349). |
| security-csrf.test.ts (119) | 9 | **Strong matrix**: forged Origin/Referer/Sec-Fetch-Site → 403 (:36-74), Origin:null → 403 (:66), same-origin pass (:75), no-origin client pass (:85), no-cookie → route 401 (:94), safe-method pass (:102), webhook exempt (:110). |

Total 39 — matches the commit-message claim (b1e58ca "39-39"). These are live-server E2E tests against the real DB with per-file `afterAll` cleanup (`cleanupTestUserData`, tests/helpers.ts:147-150; wired in all three data-writing files). Not shallow `status===200` tests.

**TOP untested scenarios (ranked by production risk):**
1. **Chargily webhook path entirely untested** — no test posts to `/api/payments/webhook`: wrong/missing signature, valid-signed paid, amount-mismatch 400 (webhook/route.ts:92-98), replay, out-of-order failed-after-paid (§1.3). The **real card money path** has zero coverage; only the sandbox settle path is tested.
2. **`overdue` strand + late-fee deadlock** (§2.1) — no test; the 30s sweep would strand first real late booking in production.
3. **Wallet withdraw fulfillment** — no test that a withdrawal is visible/actionable by anyone.
4. Admin payout-request state machine (approve/reject/mark_paid + races) — untested.
5. Wallet transfer/withdraw concurrency & caps (conditional decrement P2025 path) — untested.
6. Forgot/reset token lifecycle (bcrypt-hash scan, single-use, session revocation) — untested.
7. OAuth flows (state mismatch, silent linking, disabled account) — untested.
8. Cross-vendor IDOR on booking GET/contracts (only renew-403 covered) — untested.
9. Cancel refund boundary math (50% floor `Math.floor(totalPrice/2)`, <24h zero-rent-but-deposit-returned) — untested.
10. EXIF/PII exposure + blind-vote Sybil chain — untested (and untestable without fixture images).

Note: tests bypass the rate limiter via `x-rl-bypass: RATE_LIMIT_BYPASS_SECRET ?? "local-test-bypass"` (tests/helpers.ts:36-38) — the default secret is a **public constant in the repo**; the bypass is dead in production unless someone sets `CI_RL_BYPASS=1` (rate-limiter.ts:29-34), but deploying with that flag + unset secret would expose all limiters. Severity **LOW/MEDIUM** (config hazard).

---

## 8. SQLite Production Durability & Docker Boot Sequence

- **PRAGMAs**: WAL + `busy_timeout=5000` set once per process, awaited before first real query (src/lib/db.ts:23-40; instrumentation.ts:26-29). **Missing**: `PRAGMA foreign_keys` — Prisma's SQLite connector is documented to enforce FK by default (`UNVERIFIED` here; schema cascades like `Transaction.user onDelete: Cascade` depend on it); `synchronous` not set → WAL default FULL (safe, slower). No `SQLITE_BUSY` exposure expected single-instance with busy_timeout.
- **Data location & WAL lifecycle**: `DATABASE_URL=file:/app/data/custom.db` (docker-compose.prod.yml:24), named volume `app-db:/app/data` (:42-43) — `custom.db` + `custom.db-wal`/`-shm` persist across restarts (confirmed live locally: db/custom.db-shm/-wal exist). entrypoint does **not** delete anything: mkdir → `prisma db push --skip-generate` → bootstrap-admin → exec (entrypoint.sh:13-28). `db push` on drift: non-destructive diffs auto-apply; destructive diffs fail the boot (no `--accept-data-loss`) → crash-loop, visible, no silent wipe. **No backup mechanism exists anywhere** (`ls scripts/`, grep backup → none) and copying only `custom.db` while WAL holds commits would truncate recent transactions — **MEDIUM** (ops) flag: add a checkpoint+copy backup job before first real money.
- **bootstrap-admin.mjs idempotency**: skips if ≥1 admin exists (bootstrap-admin.mjs:26-30); creates admin only from env; **edge**: if zero admins exist and the email matches an existing customer account, it **elevates and overwrites that password** + `isVerified:true` (:32-39) — env-controlled, boot-time only. Idempotent: yes. **OK** with a note.
- **Health check honest**: `SELECT 1` + `SELECT COUNT(*) FROM "users"` → 503 on missing schema (src/app/api/health/route.ts:20-28); wired into Dockerfile HEALTHCHECK (Dockerfile:75-77) and compose (:45-50).
- **Startup fail-fast**: `NEXTAUTH_SECRET`+`DATABASE_URL` fatal in every env, `CHARGILY_API_KEY` fatal only in production (startup-checks.ts:40-58); production miss → `process.exit(1)` (instrumentation.ts:52-56). Scheduler guarded against build phase and double-start (scheduler.ts:24-25,31).
- **Caddy (Caddyfile.prod)**: no `request_body max_size` → **unlimited body proxying**; the app's 7Mi-char data-URL checks run after Next buffers the body — large-body DoS surface is bounded only by app memory. `UNVERIFIED` against Next's standalone default body limits; recommend explicit Caddy `request_body { max_size 16MB }`. Severity **MEDIUM**. No explicit upstream timeouts (Caddy defaults: none) — slow-client exposure. Severity **LOW/MEDIUM**.
  - 7MB base64 evidence uploads (~5.25MB binary → ~7.0M chars ≈ within `MAX_DATA_URL_LENGTH = 7*1024*1024`, upload-guard.ts:38) **pass** Caddy since no limit is set — uploads work today by omission, not by configuration.
  - **Real IP**: Caddy overwrites `X-Forwarded-For {remote_host}` / `X-Real-IP` (Caddyfile.prod:52-57) → `getClientIp` taking the **last** XFF entry (rate-limiter.ts:195-206) is correct behind this exact topology; app binds `127.0.0.1:3000` (compose :22) so direct exposure is prevented. Contract-signature IP logging uses the same `getClientIp` (sign/route.ts:108) — accurate behind Caddy, spoofable only if someone bypasses the compose topology. Severity **LOW** (conditional).
- **Dead route**: Caddy still routes `XTransformPort=3004` → `notifications:3004` (Caddyfile.prod:25-38) while compose removed the service (:58-61) — websocket upgrade requests to it 502 after DNS failure; plain query hits the 403 guard (:40-46). Severity **LOW**.
- Env gaps surfaced by compose: `ALLOWED_ORIGINS` is set (:40) but **no code reads it** (`rg ALLOWED_ORIGINS src` → none); `NEXT_PUBLIC_APP_URL` checked in startup warnings only (startup-checks.ts:65). Severity **LOW** (dead config).

---

# FINAL SYNTHESIS — Go / No-Go Scorecard

| # | Area | Verdict | One-line basis |
|---|---|---|---|
| 1 | Financial/Wallet/Escrow/Ledger | **CONDITIONAL** | Race/idempotency engineering is genuinely strong (CAS claims, unique barriers, single settle path) but the ledger is not double-entry, cancels misreport refunds, `PayoutRecord` is unfinalizable, withdraw has no fulfillment, duplicate checkout charges have no auto-refund. |
| 2 | State Machines & Dates | **NO-GO** (single blocker) | The `overdue` strand deadlock freezes real money and kills the advertised late-fee feature; dispute resolution moves no money; vendor has no dispute path. Everything else is solid. |
| 3 | Auth/Session/OAuth/OTP/CSRF | **CONDITIONAL** | Crypto/session hygiene is good (hashed tokens, revocation on password events, timing equalization, layered CSRF) — but password-reset and phone-OTP are **undeliverable in production** (no mail/SMS wiring), OAuth silently links accounts, email_verified unenforced. |
| 4 | KYC/KYB/Trust/Sybil | **NO-GO** | Community identity voting is blind (no photo shown), EXIF/GPS stored raw in 4 surfaces, 5-account ring mints unlimited verified users, trust has no negative paths. Upload guard itself (magic bytes/polyglot/pixel-bomb) is excellent. |
| 5 | Oracle & Email | **CONDITIONAL** | Oracle is properly gated/capped and leaks no PII; prompt claims 2FA/Elite that don't exist. Email outbox has no retry/replay/visibility and one real template with HTML injection. |
| 6 | SPA/SEO/RTL | **NO-GO for launch goals** | One URL, zero deep links, zero per-product SEO/og tags, no error boundaries; sticky footer + RTL are correct. Fine as an app, unacceptable for a marketplace that needs shareable product links. |
| 7 | Tests (39) | **CONDITIONAL** | Genuinely strong behavioral coverage of wallet-side flows; the **card path (webhook)** — the riskiest code in the repo — has zero tests; overdue/admin-payout/auth flows untested. |
| 8 | SQLite/Docker Boot | **CONDITIONAL** | WAL+busy_timeout, honest healthcheck, fail-fast env, no-wipe entrypoint all good; missing: backup strategy, FK pragma verification, Caddy body cap, stale notifications route. |

## Prioritized patch list (real production risk order)

1. **CRITICAL — Fix the `overdue` deadlock.** Add `overdue` to `VALID_TRANSITIONS` (src/lib/bookings/booking-core.ts:61-65) mapping `overdue → ["completed"]`, and admit `overdue` in `releaseEscrowCore`'s status guard (booking-core.ts:916-922) so the already-implemented late-fee math (booking-core.ts:961-964) becomes reachable; add `overdue` to the cancel guard only if business wants it cancellable. Why: today any 1-day-late booking freezes the deposit forever and forces a full vendor-unpaid admin refund (booking-core.ts:1186-1189).
2. **CRITICAL — Test the webhook, then ship it.** Add tests: invalid signature 403, valid paid → settle once, replay → already_settled, amount-mismatch 400, failed-then-paid ordering (src/app/api/payments/webhook/route.ts:86-112,141-145). Why: the only real-money ingress has zero coverage and two ordering quirks (§1.3).
3. **HIGH — Wire password-reset + OTP delivery to the existing outbox.** forgot-password must `queueEmail(RESET_TOKEN)` (src/app/api/auth/forgot-password/route.ts:104-117) and phone/send needs any SMS provider (send/route.ts:84-95); update the stale "لا بنية بريد" comment. Why: both flows generate tokens nobody receives in production.
4. **HIGH — Stop storing raw EXIF/GPS.** Re-encode through sharp (`sharp(buffer).rotate().withMetadata()…toBuffer()`) before persisting at identity/submit:229, vendors/kyb (GuardedDoc), disputes evidence:137-150. Why: GPS of ID photos leaks to every viewer.
5. **HIGH — Make community KYC non-blind or demote it.** Serve a watermarkable/downscaled photo to eligible voters (identity/route.ts:52-64 queue include) or replace the 5-vote gate with admin review; also block self-booking trust farming with an owner-rental check in booking-create. Why: identity control is currently vacuous + ring-growable.
6. **HIGH — Give wallet withdrawals an ops pipeline.** Persist a `WithdrawalRequest` (or reuse PayoutRequest with userId) at src/app/api/wallet/withdraw/route.ts:66-75 + admin listing/decision route. Why: deducted user money is currently unfulfillable and invisible to admins.
7. **HIGH — Dispute resolutions must move money.** On `approved`, invoke refund-escrow/adjust payout inside the same staff action (src/app/api/disputes/[id]/resolve/route.ts:79-97) and let vendors open disputes (disputes/route.ts:105-107). Why: بند 7/8 of every contract promise escrowed justice that the code doesn't execute.
8. **MEDIUM — Ledger honesty.** Make cancel write `ESCROW_REFUNDED` = actual credited amount + a `PlatformRevenue(source:"cancelled_rent_kept")` for retained rent (booking-core.ts:802-843); either implement `LedgerEntry` or delete the dead model (schema.prisma:477-497); fix "سنتات" comments (schema.prisma:514,539,564).
9. **MEDIUM — Money-edge hardening.** Conditional wallet decrement in the pay path (booking-core.ts:271-274, mirror transfer/route.ts:94-97); idempotency key per booking on checkout creation (checkout/route.ts:100-109); payment claim `status:"pending"` instead of `not:"completed"` + failed-branch guard for completed (webhook/route.ts:105-112,141-144); add a duration cap (e.g. ≤90 days) and a `startDate ≥ today` rule in booking-create.
10. **MEDIUM — Deep links/SEO floor.** Route views through URL (`?view=…&product=…` + popstate) and emit per-product metadata/og tags server-side; add an `error.tsx` boundary (src/app/). Why: no shareable product link = no organic acquisition, and one render crash blanks the SPA.
11. **LOW/MEDIUM ops batch** — nightly backup with `PRAGMA wal_checkpoint(TRUNCATE)` + copy (no backup exists today); Caddy `request_body { max_size 16MB }` + upstream timeouts (Caddyfile.prod); remove the dead `notifications:3004` route (Caddyfile.prod:25-38); verify Prisma FK pragma once (`PRAGMA foreign_keys` on a live connection); un-hardcode the RL bypass default secret (rate-limiter.ts:36, tests/helpers.ts:36-38); add login-CSRF mitigation (Origin check exists but login passes cookieless — accept documented, or add SameSite=Strict on the auth POST path).
12. **LOW cosmetic** — Oracle SYSTEM_PROMPT: delete the 2FA/Elite claims (oracle/route.ts:13,10); email HTML-escape `productName` (late-check.ts:92); Google callback: enforce `email_verified` and require explicit linking for existing password accounts (callback/route.ts:85-98); password policy parity (register vs reset); per-account session revocation tool for admins.

**Shortest realistic path to "one clean deploy + one real E2E rental":**
patches 1→4 above, then: fresh volume + `BOOTSTRAP_ADMIN_*` env; set `CHARGILY_API_KEY` (test mode), `RESEND_API_KEY`; run `bun test tests/` against the container; execute the golden path manually with a real CIB/Edahabia sandbox checkout (charge → webhook → confirm → sign contract → release escrow → vendor payout request → admin mark_paid). Everything needed for that loop exists in code today; the two things that will break it un-patched are the overdue deadlock (any slightly-late test booking) and the untested webhook ordering quirks.

*End of Round 2 deep-dive. Read-only audit; the only file written is this one.*
