# 7-a — Account Bridge (جسر الحساب)

**Task ID:** 7-a — port ACCOUNT features from `_legacy_app` into the active app `src/`.
**Scope:** profile GET/PUT, change-password, forgot-password, reset-password, wallet resolve-recipient + dashboard "حسابي" section + login-dialog forgot flow (+ optional wallet transfer resolution).

## Files created

| File | Donor | Notes |
|---|---|---|
| `src/app/api/auth/profile/route.ts` | `_legacy_app/api/auth/profile/route.ts` | GET (full profile, ISO dates) + PUT (validation + username uniqueness) |
| `src/app/api/auth/change-password/route.ts` | `_legacy_app/api/auth/change-password/route.ts` | POST, bcrypt.compare current + bcrypt.hash(10) new |
| `src/app/api/auth/forgot-password/route.ts` | `_legacy_app/api/auth/forgot-password/route.ts` | POST public; token stored ONLY as bcrypt hash in ActivityLog |
| `src/app/api/auth/reset-password/route.ts` | `_legacy_app/api/auth/reset-password/route.ts` | POST public; bcrypt.compare scan + atomic consume |
| `src/app/api/wallet/resolve-recipient/route.ts` | `_legacy_app/api/wallet/resolve-recipient/route.ts` | GET auth; email(lower)/phone exact, isActive |

## Files edited

- `src/views/dashboard-view.tsx` — appended `AccountSection` (GlassPanel) after existing content: profile card (firstName/lastName/phone/username + "حفظ البيانات" → PUT /api/auth/profile, inline Arabic flash/error, local refresh from response + phone prefetched via GET) and "تغيير كلمة المرور" card (current/new/confirm → POST /api/auth/change-password, inline Arabic feedback incl. weak-password / wrong-current from API). No restructuring of existing code.
- `src/app/page.tsx` — login dialog ONLY (surgical): extended agent 1-c's `authMode` to `"login" | "register" | "forgot"`; added "نسيت كلمة المرور؟" link (login mode only) → forgot mode step 1 (email → POST /api/auth/forgot-password) → step 2 (shows dev_token labeled "رمز الاستعادة" readOnly + new password + confirm → POST /api/auth/reset-password {token, newPassword}) → success notice + back to login mode (email prefilled). Pure client-side dialog state (`forgotStep`, `forgotEmail`, `forgotToken`, `forgotNewPassword`, `forgotConfirmPassword`, `notice`); no other parts of page.tsx touched.
- `src/views/wallet-view.tsx` (optional task 8 — done) — transfer dialog: recipient input is now an identifier (بريد أو هاتف), "تحقّق" button calls `/api/wallet/resolve-recipient` and displays recipient name + موثّق badge; transfer then sends `recipientId` (falls back to old `recipientEmail` path if not resolved — backward compatible).

## Donor deviations & reasons

1. **Envelope → bare JSON + Arabic errors** (per task): donor `{success, dignity_preserved, message_ar, code}` → `{ error: "رسالة عربية" }` with proper statuses; success payloads bare (`{ message }`, profile object, `{ recipient }`).
2. **`getSessionFromRequest` → `getSessionUser`**, **`logger` → `console.error`** (per task).
3. **Profile PUT fields**: donor also updated city/notificationPrefs/theme/language — the active SQLite schema has no such columns; per task only firstName/lastName/phone/username are updatable, with donor validation (names ≤100, phone ≤20, username 3–30 + uniqueness `409 اسم المستخدم مستخدم مسبقاً` — rule ported from donor register).
4. **bcrypt rounds = 10** for new password hashes and reset-token hash (task directive; donor used 12 via `hashPassword`). Login/register routes unaffected.
5. **Rate limiters** (donor used functions absent in the active lib):
   - change-password: donor `checkWalletRateLimit(userId)` → task directive (`checkLoginRateLimit if donor did, else checkGeneralRateLimit`) → `checkGeneralRateLimit(ip)` (60/min/IP). Documented in file JSDoc.
   - forgot-password + reset-password: donor `checkSmsRateLimit` (3/h/IP, absent) → `checkLoginRateLimit(ip)` (5/15min) — closest available in strictness. Per-email `checkForgotPasswordRateLimit` ported verbatim (3/h).
6. **forgot-password email infra** (documented deviation): active app has NO email infra — in non-production the response also carries `dev_token` (raw token) + `dev_note_ar: "وضع التطوير: الرمز يُعرض هنا بدل البريد — في الإنتاج يُرسل بالبريد"`; in production the fields are omitted. Anti-enumeration generic message always: `إذا كان البريد مسجلاً سيصلك رمز إعادة التعيين`. Token mechanism ported verbatim: `rawToken = crypto.randomBytes(32).toString("hex")`, TTL 1 h, ActivityLog `action: reset_token:<bcryptHash>:<expiresAtMs>`, `target: "password_reset"` (raw token never stored).
7. **reset-password parse bug fix (necessary deviation)**: donor guard `lastColon === secondColon → continue` rejects EVERY valid row — bcrypt hashes contain `$` (never `:`), so a valid row `reset_token:<hash>:<ms>` has exactly 2 colons and the guard (written for the old ISO format with ≥3 colons) skips it, making every reset fail. Confirmed against the actual DB row (2 colons, `$2b$10$…` hash). Fixed to the donor's own documented intent ("split on the first two ':' — everything in between is the hash"): `storedHash = action.slice(firstColon+1, secondColon)`, expiry after second colon. Smoke test proved the fix (was 400 with a valid token, now 200). Documented in the file's Arabic JSDoc.
8. **reset-password fields**: task client sends `{token, newPassword}` while donor required `{token, password, confirmPassword}` — route accepts both shapes; confirmPassword checked only when present.
9. **Session invalidation**: donor does NOT invalidate sessions on change-password or reset-password → ported verbatim (verified: original session still valid after both operations).
10. **Body-size limit 1024 → 413** (donor `readValidatedBody`) ported manually to forgot/reset routes.
11. **wallet-view optional enhancement** was trivial and low-risk (see above); it preserves the old email-only path.

## Verification evidence (curl, cookie jar, dev server :3000)

- **tsc**: `bunx tsc --noEmit` → exit 0 (baseline before work and after every stage).
- **login** user@standard.dz → 200.
- **GET /api/auth/profile** → 200, full camelCase payload incl. `phone`, `is2FaEnabled`, `createdAt` ISO.
- **PUT /api/auth/profile**:
  - firstName 101 chars → 400 `الاسم الأول طويل جداً`
  - username "ab" → 400 `اسم المستخدم يجب أن يكون بين 3 و 30 حرفاً`
  - phone 21 chars → 400 `رقم الهاتف غير صالح`
  - username "admin" (taken) → 409 `اسم المستخدم مستخدم مسبقاً`
  - success phone change → 200 (updated payload) then restored → 200; unauthenticated PUT → 401.
- **POST /api/auth/change-password**:
  - wrong current → 401 `كلمة المرور الحالية غير صحيحة`
  - weak (7 chars) → 400; no-digit → 400; same-as-old → 400
  - success → 200 `تم تغيير كلمة المرور بنجاح`; re-login with new password → 200; original session still valid (donor behavior); changed BACK to password123 → 200; re-login password123 → 200.
- **POST /api/auth/forgot-password**:
  - unknown email → 200 generic message (no dev_token) — anti-enumeration
  - missing email → 400; uppercase email normalized (USER@… got token)
  - known email → 200 + `dev_token` (64 hex chars) + `dev_note_ar`
  - per-email limit: 4th request for same email → 429; IP limit: 6th request same IP → 429.
- **POST /api/auth/reset-password**:
  - missing token → 400; bad token → 400 `رمز إعادة التعيين غير صالح أو منتهي الصلاحية`
  - mismatched confirm → 400; weak password with GOOD token → 400 (token not consumed)
  - good token + strong password → 200; login with new password → 200; token reuse → 400 (single-use, row deleted)
  - forgot again → new token → reset back to password123 → 200; final login password123 → 200.
- **GET /api/wallet/resolve-recipient**:
  - no auth → 401; by email → 200 `{recipient:{id,name,username,isVerified,trustScore}}`; uppercase email normalized → 200; by phone (URL-encoded spaces) → 200; unknown → 404 `المستلم غير موجود`; short identifier → 400 `المعرّف قصير جداً`.
- **Wallet integration (optional task)**: user balance 17,890 → resolve vendor by phone → transfer 100 via `recipientId` → 200 (17,790 / 250,600); vendor login → 200; transfer 100 back via `recipientEmail` → 200; balances restored exactly (17,890 / 250,500).
- **dev.log**: `tail -60` — no compile errors from my files (only normal request logs + pre-existing dev-supervisor noise); homepage GET / → 200; client chunks contain new strings (نسيت كلمة المرور / رمز الاستعادة / حسابي / resolve-recipient manifests present in `.next/dev`).

## Cleanup

- No test users/products/products created. Demo data restored: password `password123` (proven by final login 200), phone `0770 123 456`, username unchanged, wallet balances restored.
- ActivityLog rows from tests (`password_reset` trail + consumed `reset_token` rows deleted by the mechanism itself) left in place per task instructions.
- Sessions created by test logins are normal app data (7-day expiry), left untouched so as not to disturb concurrent agents.
- Test limiter buckets (`login:<fake-IP>`, `forgotpw:<test-email>`) are in-memory only and expire within 15 min / 1 h.

## Skipped

Nothing skipped. Optional task 8 (wallet transfer identifier resolution) was implemented because it was low-risk and backward compatible.
