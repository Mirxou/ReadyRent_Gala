# Task 7-b — Vendor Products Bridge (work record)

Agent: 7-b · Date: 2026-12-11 · Directory: /home/z/my-project

## Files created

1. `src/app/api/products/admin/route.ts` — GET (list) + POST (create).
2. `src/app/api/products/admin/[id]/route.ts` — GET + PUT + DELETE (single product).
3. `src/app/api/products/search-suggestions/route.ts` — public GET ?q= suggestions.

## Files edited

4. `src/views/vendor-view.tsx` — extended ONLY the "منتجات المتجر" section:
   - "إضافة منتج" SovereignButton (primary, sm) opens a shadcn Dialog form
     (nameAr*, name, description textarea, pricePerDay*, depositAmount,
     category Select fed from public `/api/catalog` {categories},
     listingType Select rental|sale, locationName, primaryImage URL).
   - Client-side Arabic validation → POST `/api/products/admin`;
     success flash (Arabic, dismissible) + `load()` refresh;
     API errors surfaced inline in Arabic inside the dialog.
   - Per-product row: "تعديل" (ghost) prefills the same dialog from
     GET `/api/products/admin/[id]` then PUT; "حذف" (danger) with Arabic
     `window.confirm`, DELETE endpoint — 409 Arabic error surfaced inline.
   - Kept existing structure/styling (GlassPanel header, status pills,
     max-h-96 lists, payout & orders sections untouched).
   - New imports only: `Pencil, Plus, Trash2` (lucide), `Textarea`,
     Dialog family from shadcn. No emojis, no test files.

## Donor → active-app deviations (with reasons)

Donor files read fully: `_legacy_app/api/products/admin/route.ts`,
`_legacy_app/api/products/admin/[id]/route.ts`,
`_legacy_app/api/products/search-suggestions/route.ts`.

1. **Envelopes dropped**: donor `{success, dignity_preserved, data, message_en}` →
   bare camelCase JSON with Arabic `error` strings per active-app conventions
   (`NextResponse.json({ error: "عربية" }, { status })`).
2. **Vendor ownership corrected**: donor compared `product.vendorId !== session.userId`
   which is wrong (products.vendorId references vendors.id, not users.id). Active
   app resolves the vendor row via `db.vendor.findFirst({ where: { userId } })`
   and compares with `vendorRow.id` — this fixes the donor bug the task called out.
3. **GET scope per task**: donor returned paginated snake_case rows with counts;
   task wanted a simpler payload → newest-first take 100, fields the vendor UI needs
   (id, nameAr, name, pricePerDay, depositAmount, isAvailable, rating, listingType,
   categoryId, categoryName, primaryImage-or-first-image, vendorNameAr). No `isActive`
   field exists on Product in prisma/schema.prisma (checked; only User/Vendor have it),
   so it is omitted.
4. **POST validation**: donor's rules ported (name OR nameAr required, price > 0,
   category must exist, images JSON serialization, slug derivation + `product-${Date.now()}`
   fallback) PLUS task-required extras: length limits (name 120, description 2000,
   location 120), pricePerDay/depositAmount must be integers, depositAmount ≥ 0,
   listingType ∈ {rental, sale}, locationName optional. Added a slug-collision
   safeguard (`-${Date.now()}` suffix when slug already taken) because `slug` is
   @unique — donor would 500 on duplicates.
5. **POST vendor self-heal kept verbatim**: vendor without a Vendor row gets one
   created (donor behavior); GET however returns 403 Arabic for vendor with no
   vendor row (task instruction).
6. **POST rate-limited** with `checkCreateRateLimit(getClientIp(req))` (429 Arabic).
7. **PUT allowed fields**: donor's set (name, nameAr, description, pricePerDay,
   primaryImage, images, sizeOptions, colorOptions, isAvailable, categoryId, slug,
   listingType) + active-app fields depositAmount, locationName; same validation as
   POST; `slug`/`isPremium` restricted to admin/staff (donor let anyone pass slug).
8. **DELETE roles**: donor allowed admin/staff only; task says owner-vendor or admin →
   implemented vendor-owner + admin + staff (supervisor pattern consistent with donor's
   GET/PUT). The donor's **active-bookings guard ported verbatim**: count of bookings
   with status in [pending, confirmed, active] → 409 with count, then hard delete.
9. **search-suggestions**: donor min length 1, take 10, returns deduped name strings.
   Task overrides: min 2 chars → `[]`, top 8, shape `[{ id, nameAr, primaryImage }]`.
   Kept donor aspects: `isAvailable: true` filter, `orderBy rating desc`, matches on
   name/nameAr contains. Errors Arabic (500).

## Schema facts confirmed (prisma/schema.prisma)

- Product: id, name, nameAr, slug @unique, description?, pricePerDay Int,
  images String @default("[]"), primaryImage?, locationName?, isAvailable Bool
  @default(true), rating Float @default(0), trustScore Int @default(0), isPremium,
  isVerified, listingType @default("rental"), sizeOptions/colorOptions "[]",
  depositAmount Int @default(5000), vendorId?, categoryId (required).
  **No `isActive`/`status` on Product** — only User/Vendor have isActive.
- Vendor has `userId` → ownership resolution. Booking statuses:
  pending/confirmed/active/completed/cancelled.

## Verification evidence (real HTTP statuses, dev server :3000)

- `bunx tsc --noEmit` → **exit 0** (run after ALL edits).
- Login vendor@standard.dz → `GET /api/products/admin` **200**, 5 own products only
  (all vendorNameAr "دار القصر للأزياء", camelCase fields).
- POST validation 400s (Arabic): price 0 → `{"error":"السعر اليومي يجب أن يكون عدداً صحيحاً أكبر من صفر"}`,
  missing name → `"اسم المنتج مطلوب (عربي أو لاتيني)"`, bad category → `"التصنيف غير موجود"`,
  listingType "lease" → `"نوع الإدراج يجب أن يكون إيجاراً أو بيعاً"`, deposit -5 and
  fractional price 99.5 → 400 Arabic.
- POST valid → **201** `{"id":"cmxj3tb4p00b3nnwpuurwbode", ...camelCase}`.
- `GET /api/products/admin/[id]` → **200** full product (category embedded, arrays parsed).
- PUT rename+price → **200** (nameAr "منتج اختبار الوكيل 7ب معدّل", pricePerDay 4100);
  PUT price -3 → **400**; GET nonexistent → **404**.
- Login user@standard.dz → GET /api/products/admin → **403**
  (`هذه الصفحة مخصّصة للإدارة والبائعين`); unauthenticated → **401**.
- Login admin@standard.dz → GET → **200**, 22 products across 7 vendors
  (incl. vendor's + the created one; vendor scoping proven).
- Ownership guard: vendor GET/PUT/DELETE another vendor's product → **403**
  `هذا المنتج لا ينتمي لمتجرك`.
- DELETE guard verbatim: admin DELETE product with pending booking → **409**
  `لا يمكن حذف منتج مرتبط بـ 1 حجز نشط — ألغِ الحجوزات أولاً`.
- search-suggestions: `?q=قفطا` → **200** 6 items `[{id, nameAr, primaryImage}]`;
  `?q=ق` (1 char) → **200** `[]`; no q → `[]`; latin "Agent" matched created product.
- Cleanup: vendor DELETE own test product → **200** `{ok:true,id}`; vendor GET → 5
  products (gone), admin GET → 21 (gone); second DELETE → **404**.
- dev.log tail: only successful route executions for my files; a transient 500 on
  GET / (no stack, file untouched by me — page.tsx owned by another agent, mtime
  14:05) resolved itself; subsequent GET / → **200** with no compile errors from
  my files. Pre-existing noise: `.zscripts/dev-supervisor.sh` `[: missing ]'` lines
  (infra script, not mine).

## Forbidden files untouched

src/app/page.tsx, dashboard-view, system-view, product-dialog, wallet-view — not
modified. `_legacy_app` read-only (never written). No restarts, no builds, no test
files, no emojis.
