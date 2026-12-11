# Task 1-b — Legal Bridge (work record)

Agent: legal-bridge (backend 8 routes + 2 views)
Scope: port missing legal/judicial features from `_legacy_app` into ACTIVE app `src/`.

## Donor files read (fully)
- `_legacy_app/api/disputes/[id]/route.ts`
- `_legacy_app/api/disputes/[id]/messages/route.ts`
- `_legacy_app/api/disputes/[id]/evidence/route.ts`
- `_legacy_app/api/disputes/[id]/resolve/route.ts`
- `_legacy_app/api/disputes/[id]/appeal/route.ts`
- `_legacy_app/api/disputes/[id]/history/route.ts`
- `_legacy_app/api/verification/submit/route.ts`
- `_legacy_app/api/contracts/generate/route.ts`

## Canonical active-app patterns followed
- Auth: `getSessionUser(req)` from `@/lib/session`; errors `NextResponse.json({ error: "عربية" }, { status })`; JSDoc بالعربية.
- Dispute authorization via `canManageBooking` (`src/lib/booking-core.ts`) — owner / vendor-of-product / admin / staff.
- Rate limiters from `@/lib/rate-limiter`: `checkCreateRateLimit` (evidence), `checkEscrowRateLimit` (resolve), `checkVerificationSubmitRateLimit` (identity submit).

## Files created (backend)
- `src/app/api/disputes/[id]/route.ts` — GET: detail + messages asc + booking summary + parties + `myRole`(owner/vendor/admin/staff/none) + `viewerRole`.
- `src/app/api/disputes/[id]/messages/route.ts` — POST { content } 1..2000; first party message moves filed→under_review (donor logic); notification to counterpart (fixed: vendor notified via Vendor.userId, not vendorId).
- `src/app/api/disputes/[id]/evidence/route.ts` — POST { fileName, dataUrl, note } JSON (donor was multipart→files API, not ported). Storage: DisputeMessage.message = JSON `{kind:"evidence",fileName,dataUrl,note}` (type "message", sender=user); UI parses it (parseEvidence in justice-view). Limit 7Mi chars (~5MB binary) → 413 Arabic. checkCreateRateLimit(IP). Whitelist jpeg/png/webp/gif/mp4; SVG blocked.
- `src/app/api/disputes/[id]/resolve/route.ts` — POST admin/staff + checkEscrowRateLimit. resolution enum from donor: approved|rejected (schema has no resolution column → verdict recorded in system DisputeMessage; resolvedAt = updatedAt). Status filed/under_review/mediation/appealed → resolved; two system messages (verdict + status change) — donor verbatim. Notifications to BOTH parties (dedup).
- `src/app/api/disputes/[id]/appeal/route.ts` — POST owner only, status resolved|closed → "appealed" (supported by schema status enum) + type "appeal" message + system status-change message + notification. Body { reason, description? } — donor required both; description made optional per task's UI spec (documented).
- `src/app/api/disputes/[id]/history/route.ts` — GET party (widened from donor's owner/admin to any party via canManageBooking, per task). Timeline: creation pseudo-entry + messages asc, isStatusChange = system && startsWith "تم تغيير حالة النزاع" (donor mechanism).
- `src/app/api/identity/submit/route.ts` — POST { photoDataUrl, notes? }: data:image/ + jpeg/png/webp/gif whitelist (SVG blocked), ≤7Mi chars (~5MB binary) → 413; checkVerificationSubmitRateLimit(3/h). Reject existing pending/verified (409); resubmission after rejected/ai_rejected deletes old row+votes (donor). facePhoto stores the data URL (no Cloudinary in this env; field is free text, was base64 historically). notes stored in aiAnalysis as JSON `{kind:"submission_notes",notes}` (only free JSON column; no notes field in schema). Notification type trust. Status values consistent with GET /api/identity queue.
- `src/app/api/contracts/generate/route.ts` — POST { bookingId }, owner-or-admin(staff) via canManageBooking (vendor → 403, donor semantics); booking must be confirmed/active (donor BUG-4); idempotent: existing contract returned with created:false (deviates from donor's 409 per task); fresh creation reuses `ensureContract` from booking-core (NO duplicated contract-building); notification to booking owner (renter) instead of the generating session (documented).

## Files edited (frontend)
- `src/views/justice-view.tsx` — added DisputeDetailDialog: parties (renter/vendor), booking summary, message thread (evidence JSON parsed → attachment card w/ fileName+note+image preview+download), reply box (POST messages), evidence attach form (file input, client 5MB check, FileReader→dataURL), resolve form (resolution select + note) for admin/staff (viewerRole from detail response), appeal form (reason + optional description) for owner on resolved/closed. All feedback inline Arabic (matches formError/okMsg style); refresh after every action (load() + detail refetch). Evidence JSON also rendered compactly in the "نزاعاتي" inline list via parseEvidence. Local types defined in-file (types.ts is protected).
- `src/views/identity-view.tsx` — added submit form when session && (!verification || rejected/ai_rejected): file input accept="image/*" with client-side 5MB check + FileReader→dataURL preview, optional notes textarea → POST /api/identity/submit → flash confirmation + load() refresh (status becomes pending so form hides). Added ai_rejected status label.

## Verification
- `bunx tsc --noEmit` → 0 errors, exit 0 (project-wide).
- dev.log: no compile crashes; all new routes hit during live smoke tests (200/201/400/403/409/413 as expected).
- Live E2E tests done against dev server with real cookies (usr0001 owner, admin, vendor@standard.dz):
  detail myRole owner/vendor/admin; unauth 401; messages 201/400; evidence 201 + 413 oversized; appeal resolved→appealed→400 repeat; resolve 403 non-admin + resolved from appealed; history timeline flags status changes; identity submit 409 existing / 201 fresh (pending visible in GET /api/identity) / SVG blocked; contracts generate 400 missing / 404 unknown / 400 pending booking / 200 created:false idempotent (owner+admin) / 201 created:true fresh (after deleting contract on a test paid booking) / 403 vendor+non-owner.
- Pre-existing note: an earlier page.tsx parse error (from a previous agent's auth edit) was observed at start; it was fixed by a concurrent agent mid-task — page.tsx NOT touched by me (forbidden).

## Data mutations during smoke tests (dev sandbox)
- Dispute `cmxda4t570001qgd3ln6a8a01`: +test message, +evidence message, appeal→resolve cycle (back to resolved).
- Vendor user identity verification row created (status pending).
- Admin test booking (confirmed, paid from wallet, contract generated) — realistic sandbox data left in place.
