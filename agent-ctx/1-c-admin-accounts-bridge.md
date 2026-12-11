---
Task ID: 1-c
Agent: Admin + Accounts Bridge
Task: Port admin routes + self-registration from legacy app into active app (STANDARD.Rent, Arabic RTL)

## Work Log

### Backend files created (11)
1. `src/app/api/auth/register/route.ts` — POST public self-registration. Rate limit (checkRegisterRateLimit 3/h/IP), body-size guard 1024 (donor), donor validation rules (email format, password ≥ 8, confirmPassword match incl. password_confirm alias, username 3–30 optional, names ≤ 100, phone ≤ 20 — donor does NOT validate Algerian phone format). Email normalized lowercase (case-insensitive uniqueness). Username derived from email local-part if absent (only if 3–30 chars, else null). bcrypt hash rounds 12 (donor auth-server value). Creates user role=customer, trustScore/walletBalance left to schema defaults (donor behavior). Session created + `sr_session` HttpOnly cookie set EXACTLY like login route; returns login-shaped `{ user: {...} }` payload with 201.
2. `src/app/api/admin/users/route.ts` — GET admin/staff. `?q=` (+`?search=` alias) OR-search across email/username/firstName/lastName, `?role=` filter, newest-first, take 100, returns `{ users, total }` (active-app bare-JSON envelope).
3. `src/app/api/admin/users/[id]/route.ts` — PATCH admin ONLY (narrower than donor's admin/staff — per task spec) + checkAdminMutationRateLimit. Accepts partial role/isActive(is_active)/isVerified(is_verified)/trustScore. Guard: cannot change own role OR deactivate self (donor logic + task extension). Updates, writes Arabic ActivityLog entry describing the change (`admin_update_user` + `user:{id} (changes)` + ip), notification to affected user on role change (type system, Arabic). trustScore clamped 0–100.
4. `src/app/api/admin/staff/route.ts` — GET admin only. Donor's where clause kept verbatim: role in [admin, staff, vendor, manager, support, delivery], optional role filter within set, newest-first take 200.
5. `src/app/api/admin/bookings/route.ts` — GET admin/staff. All bookings newest-first take 100, renter name + product name (booking.productName ?? product.nameAr ?? product.name) + status(+Arabic label) + escrowStatus + totalPrice + `?status=` filter.
6. `src/app/api/admin/bookings/stats/route.ts` — GET admin/staff. Donor metrics mirrored (totalBookings, byStatus groupBy, completedRevenue/pendingRevenue/activeRevenue aggregates, thisMonth/lastMonth counts, growthPercent) + task extensions escrowHeld (sum where escrowStatus=held) and activeVendors (vendor count where isActive).
7. `src/app/api/admin/payout-requests/route.ts` — GET admin/staff. Queue take 100 with vendor name/nameAr, requester display name, amount, method + Arabic method label (donor's ccp/baridimob/rib map + schema-comment keys ccp_transfer/bank_transfer/chargily_payout), account name/number, status, adminNote, transferRef, processedAt + pending count/amount aggregates.
8. `src/app/api/admin/payout-requests/[id]/route.ts` — PATCH admin + checkAdminMutationRateLimit. Donor state machine verbatim: approve:[pending], reject:[pending,approved] (note ≥ 3 required), mark_paid:[pending,approved] (transferRef ≥ 3 required); terminal paid/rejected. Concurrency-guarded `updateMany` where status in allowed set (donor). Updates status/adminNote/transferRef/processedBy/processedAt. DEVIATION (documented in file): donor used email-outbox — replaced with db.notification (no email infra in active app), Arabic messages for approve/reject/mark_paid. No wallet/PayoutRecord side effects — donor has NONE (only updates PayoutRequest) so none invented.
9. `src/app/api/admin/branches/route.ts` — GET admin/staff list newest-first; POST admin + rate limit, name required (400 Arabic if missing), accepts donor's full field set (nameAr/code/city/address/phone/email/lat/lng/isActive).
10. `src/app/api/admin/branches/[id]/route.ts` — PATCH + DELETE admin + rate limit; 404 Arabic if branch missing (donor returned raw 500 on missing id — improved with explicit check).
11. `src/app/api/admin/activity-logs/route.ts` — GET admin/staff, newest-first limit 100 (max 200 via `?limit=`), optional `?action=` filter, includes user email/username, Arabic "نظام" fallback.

### Frontend files edited (2)
- `src/app/page.tsx` — SURGICAL edit (login dialog only): added `authMode` login/register toggle link «إنشاء حساب جديد»/«تسجيل الدخول» switching the same dialog; register form (الاسم الأول, الاسم الأخير, البريد, اسم المستخدم (اختياري), كلمة المرور, تأكيد كلمة المرور); `handleRegisterSubmit` mirrors the login success path exactly (setSession, close dialog, homeTabFor, dataRefreshKey++); Arabic inline errors from API `error` field + client-side password-match check; demo-accounts block and login fields only render in login mode; conditional title/description. Nothing else in the file restructured.
- `src/views/system-view.tsx` — added `AdminSections` component (same file) rendered below existing content. Gates on role from /api/auth/session (fetch first; only admin/staff fetch admin APIs). Sections added matching existing GlassPanel/tile/list styling: (1) بطاقات إحصاء الحجوزات (stats tiles + 3 sub-cards + growth chip); (2) جدول المستخدمين — shadcn Table, search input (debounced 400ms) + role Select filter; admin-only per-row role Select + active Switch → PATCH + refresh + inline Arabic confirmations (green notice, auto-dismiss 4s) with own-row controls disabled; (3) طابور طلبات السحب with per-row note input + approve/reject SovereignButtons (admin only; approve only on pending per state machine); (4) سجل النشاط feed; (5) طلبات الحجز compact table. Long lists use max-h-96/80/72/64 overflow-y-auto per UI rules.

### Decisions / deviations
1. Register: role forced to `customer` (task spec); donor's vendor-onboarding path (Vendor row creation) dropped — bridge exposes customer self-registration only, form has no vendor/business fields. Documented.
2. Register email case-insensitivity via lowercasing before unique check + storage (SQLite unique is case-sensitive by default).
3. trustScore/walletBalance on register: not set → schema defaults 0/0 (donor does the same — task's "or 0/50" alternative not applicable; donor followed).
4. Admin mutations narrowed to admin-only (users PATCH, payout PATCH, branches POST/PATCH/DELETE, staff GET) per task spec — donor allowed staff on several.
5. users PATCH allowed set = union of donor's (role/is_active/is_verified) + task's trustScore; also accepts snake_case aliases.
6. Payout: notification instead of email (DEVIATION REQUIRED by task, documented in route JSDoc). No wallet/PayoutRecord mutations — donor performs none at payout decision time; not invented.
7. Payout method labels: extended donor's map with schema-comment keys (ccp_transfer/bank_transfer/chargily_payout) with raw fallback.
8. Envelope adapted from donor's `{success, dignity_preserved, data}` to active-app bare JSON with named camelCase keys + `{ error: "عربية" }`.

### Verification
- `bunx tsc --noEmit` → 0 errors (final; earlier transient pre-existing error in another agent's untracked file src/app/api/payments/payments/route.ts disappeared by final run).
- dev.log: `✓ Compiled` clean after final touches; GET / 200. (Transient mid-edit parse errors during editing, resolved.)
- Live smoke tests (curl, then FULL cleanup of all test rows):
  - register: success + cookie + derived username `bridge1c.test`; dup email (case-insensitive) 409 Arabic; weak password 400; rate limit 429 after 3 attempts.
  - admin users GET + q/role filters; staff GET; bookings/stats/bookings GET; payout queue; activity-logs; branches GET.
  - users PATCH: role promote/revert, trustScore, self-role + self-deactivate guard 400 Arabic, ActivityLog Arabic entries verified.
  - payout PATCH: full state machine (missing ref 400, approve, double-approve 409, reject-no-note 400, reject-with-note, mark_paid direct from pending, invalid transition 409), notifications delivered to target user.
  - branches POST/PATCH/DELETE + 404 path; 401 unauth; 403 customer-role mutation.
- Test data purged (user, sessions, notifications, payout requests, activity logs, test branch); temp scripts removed.

### Incomplete items
None. All 11 backend routes + both frontend edits delivered and verified.
