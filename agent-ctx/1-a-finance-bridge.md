# Task 1-a — Finance Bridge (work record) — COMPLETED

Agent: finance-bridge
Scope: ported missing financial features from `_legacy_app` into the ACTIVE app (`src/`).

## Backend files created (9)
- `src/app/api/payments/methods/route.ts` — GET, public. Card/Chargily availability via `isChargilyConfigured()`, manual methods (baridimob/ccp/bank) reported unavailable. Returns `{ methods: [{id, nameAr, available, noteAr}] }`.
- `src/app/api/payments/payments/route.ts` — GET (auth). Payment history (50 newest) incl. booking productName (batch lookup — Payment has NO booking relation in schema).
- `src/app/api/subscriptions/subscribe/route.ts` — POST (auth). checkWalletRateLimit; plan exists/active; no active duplicate (409); atomic wallet deduct + Transaction(EXPENDITURE, ref=subscriptionId) + UserSubscription(30d) + PlatformRevenue(subscription) + Notification. Insufficient → 402 (active-app style; donor used 400).
- `src/app/api/subscriptions/cancel/route.ts` — POST (auth). Body `{planId?}`; donor behavior when planId given; otherwise cancels the user's active subscription (newest). Notification included.
- `src/app/api/insurance/purchase/route.ts` — POST (auth). Body `{planId, bookingId?}`. If bookingId: ownership + ALREADY_INSURED (409) + hasInsurance=true (donor). Standalone if absent. Atomic: deduct + Payment(completed/wallet) + Transaction(EXPENDITURE) + Notification(in-tx) + PlatformRevenue(insurance). 402 on insufficient.
- `src/app/api/vendors/payout-requests/route.ts` — GET+POST (auth, vendor|admin). Donor's exact balance math: available = Σ PayoutRecord(status != failed) − Σ PayoutRequest(status != rejected), recomputed INSIDE the creation tx. MIN 1000 / MAX 1,000,000 DZD; methods ccp|baridimob|rib; per-method account validation (CCP 8-20 digits, RIP/RIB 20). Accepts `{amount, method, destination}` (task shape) AND legacy `account_name/account_number`. Notification instead of donor's email outbox (src has no email lib; email outbox non-fatal in donor anyway). checkPaymentRateLimit (10/min) replaces donor's `withIdempotency` (idempotency lib not portable without new lib file).
- `src/app/api/bundles/[id]/route.ts` — GET, public. Bundle detail + product snapshots (active-app camelCase shape).
- `src/app/api/bundles/[id]/calculate-price/route.ts` — POST `{days}` (1..365). Donor math: Σ pricePerDay×days − Math.floor(subtotal×discount%).
- `src/app/api/bundles/[id]/book/route.ts` — POST `{startDate, days, notes?}`. ONE Booking (productName = bundle nameAr, productId null — bundle has no vendor in schema), total from calculate-price math, atomic wallet deduct + Payment(completed/wallet/held) + Transaction rows EXPENDITURE + ESCROW_HELD + Booking(confirmed, escrowStatus=held) + Notification; ensureContract() from booking-core reused (null-safe) outside tx. 402 + Arabic msg w/ required amount when insufficient. checkWalletRateLimit applied.

## Frontend files edited (3)
- `src/views/plans-view.tsx` — wallet balance header display (fetch /api/wallet); "اشترك الآن" per subscription plan (disabled + red hint when balance < price; success → refresh plans + wallet + inline Arabic flash); "إلغاء الاشتراك" on the active-plan card; "شراء التأمين" per insurance plan with the same balance gate. Inline flash/error banners per bookings-view pattern.
- `src/views/vendor-view.tsx` — new "سحب الأرباح" section between orders and products: available-balance card (earned−committed breakdown), wallet balance, withdrawn, pending count; withdrawal form (amount Input + shadcn Select method + destination Input + per-method hint + min-gate disable); request list (max-h-96 overflow-y-auto) with Arabic status pills; inline flash/error; refresh after submit.
- `src/views/bundles-view.tsx` — per-bundle days Input + startDate Input (default tomorrow) + "احسب السعر" (shows total + savings) + "احجز الباقة" (401 → login prompt; 402 → Arabic insufficient message; success → Arabic flash mentioning bookings tab — no tab navigation possible since page.tsx is frozen and BundlesView has no nav prop).

## Key decisions / deviations from donor
1. Bundle booking: ONE Booking named after the bundle (task's pragmatic adaptation) instead of donor's per-item bookings; wallet payment at book time (donor created pending bookings with only an ESCROW_HELD row and no payment).
2. Payout availability: donor's exact formula (status != failed / != rejected), NOT "pending_payout only" as the task text hinted — donor computation took precedence per instructions.
3. Insurance purchase: bookingId optional (task) — donor required it; standalone purchase creates Payment with null bookingId.
4. Response style: bare JSON + Arabic errors (active app) instead of donor's `{success, data, dignity_preserved}` wrappers; insufficient funds → 402 (active-app convention) instead of donor's 400.
5. Rate limits: checkWalletRateLimit on subscribe/insurance/bundle-book (money movement, per task); checkPaymentRateLimit on payout POST (replaces non-portable idempotency wrapper).
6. Subscribe has no role gate (donor behavior) — the "(customer)" note in the task describes the primary actor; vendor/admin can also subscribe (frontend shows buttons for any session).
7. Payouts POST vendor resolution: userId link only (active dashboard pattern), no donor full-name fallback; GET keeps admin supervision fallback like the dashboard.
8. Payment-methods list: card + baridimob/ccp/bank (task enumeration); donor's `logger` and `dignity_preserved` dropped (not in active app style).

## Verification
- `bunx tsc --noEmit` → exit 0, zero errors (also fixed a tsc error in payments route: Payment↔Booking has no Prisma relation — batch lookup instead of `include`).
- dev.log: no compile crashes from my files; routes exercised live.
- curl smoke tests: methods/payments/bundles detail/calc/book(401/402/success)/subscribe(201/409)/cancel/insurance(standalone/linked/409)/payouts(GET/POST validations/201) — all Arabic errors as expected; wallet math verified (balance, EXPENDITURE/ESCROW_HELD/DEPOSIT rows).
- Browser (agent-browser) end-to-end: plans subscribe + cancel + insurance purchase flashes verified; bundle calc + 402 + success booking flash verified; vendor payouts section + form submit (POST 201 + list refresh) verified. (Note: agent-browser physical mouse clicks intermittently failed to land — DOM .click() fired the same handlers fine; environment quirk, not a code issue.)
- NOTE: `src/app/page.tsx` had a transient syntax error mid-verification — a CONCURRENT agent was editing it (file is forbidden to me); it self-resolved and final tsc passes.
