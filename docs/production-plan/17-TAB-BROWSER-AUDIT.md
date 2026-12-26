# 17 — التحقق القاسي لكل تبويب عبر المتصفح (كل تبويب على حدة)
# Harsh per-tab browser verification — every tab, one by one

## التاريخ: 2026-12-18 — فحص قاسٍ لكل تبويب عبر المتصفح (كل تبويب على حدة)
## Method: agent-browser real Chrome, RTL viewport, console+network+DB cross-check

### 0. الجذر (Root cause blocking everything)
- DB was EMPTY (42/42 tables, 0 users, 0 products) — repo-verify commit rebuilt db but seed
  was never re-run in the dev workflow. All tabs empty, all logins 401.
- FIX APPLIED LIVE: `NODE_ENV=development bun prisma/seed.ts` → 3 users, 20 products,
  6 vendors, CMS pages, bundles, etc. Login matrix verified after restore.

### 1. per-tab verdicts (كل تبويب)
| # | Tab | Verdict | Notes |
|---|-----|---------|-------|
| 1 | الكتالوج | PASS | filters (category 20→6), search, empty-state; picsum 302 ok; 5 no-img cards = testimonials (by design) |
| 2 | الباقات | PASS | price calc: 83.640 دج / 3 أيام + savings shown; date default 2026-12-19 |
| 3 | البائعون | PASS | 6 cards, trust scores (87-96), ratings, product counts |
| 4 | الدليل المحلي | PASS | 22 cards, verified badges, price ranges, واتساب buttons |
| 5 | الحرفيون | PASS | specialty tags, ratings, stats (طلب مكتمل/خلال ساعة) |
| 6 | الخدمات | PASS | categories filter; booking dialog opens for guest (backend 401-guards; note UX) |
| 7 | الخلاصة | PASS | feed empty-state correct; vouch gated "سجّل الدخول أولاً للمشاركة" |
| 8 | العدالة | PASS | charter + dispute form + public record empty-states |
| 9 | الهوية | PASS | guest gate → authed KYC: sharp magic-decode rejects fake JPEG; real JPEG → VLM fail verdict w/ Arabic findings, ai_rejected persisted; rate-limit 3/h counts failed attempts (by design) |
| 10 | الاشتراكات | PASS | 4 tiers + 3 insurance + transparent fees; subscribe gated |
| 11 | المجلة | PASS | 2 posts; dates = today (sandbox clock 2026) |
| 12 | نبض النظام | PASS | live stats accurate vs DB; guest sees masked revenue |
| 13 | لوحة الثقة | PASS | welcome, trust badge, 3 stat cards, session info, profile+password forms, wishlist empty-state |
| 14 | المحفظة | PASS | topup flow: 5,000 دج simulated → DB 45,250→50,250 ✓ 3 tx rows |
| 15 | حجوزاتي | PASS | FULL golden path: pending→pay escrow 41,000→confirmed+held→sign contract (typed signature + IP + SHA-256)→بدء الإيجار→استلام+تحرير: deposit refund 5,000→14,250, vendor payout_record 32,400 pending_payout, platform revenue 3,600 ✓ |
| 16 | السلة | PASS | add→2 أيام 41,000 breakdown (كراء 36,000+وديعة 5,000)→checkout creates booking ✓ |
| 17 | عقودي | PASS | draft→signed flow, SHA-256 fingerprint, signature types |
| 18 | الإشعارات | PASS | 9 live events from walkthrough flows; mark-all-read → DB unread=0 |
| 19 | لوحة البائع | PASS (vendor login) | 6 stat cards, accounting 12-month table, product إيقاف العرض toggle (is_available 1→0 in DB ✓), payout gating: available<1,000 → disabled + amber hint ✓ |

### 2. Admin extras
- dashboard: Elite badge, trust 100/100, role مدير, Silver seal REF ✓
- system (admin): revenue ledger 3,600 دج matches platform_revenue; user table accurate;
  audit log seeded entries ✓
- KYC admin: ai_rejected requests NOT in community queue (correct lifecycle) ✓

### 3. الملاحظات المؤكدة (bugs to fix — confirmed)
- **F1 (Critical, data)**: 5/6 seeded vendors have `user_id = null` → their earned payouts
  (e.g. 32,400 دج for تراث تلمساني from the golden path) are unclaimable forever — no
  vendor user can log in to request withdrawal. FIX: seed vendor users for every vendor.
- **F2 (display)**: system-view.tsx:218 renders `(r.rate * 100).toFixed(0)%` → shows
  «عمولة حجز (1000%)». `rate` is already a percentage (10 = 10%). FIX: render rate as-is.
- **F3 (content)**: seed CMS pages = about/terms/privacy only; footer links to `faq` →
  «الصفحة غير موجودة». FIX: add faq page to seed.

### 4. ملاحظات غير bugs (recorded)
- picsum.photos external dependency for catalog/vendor/artisan/bundle images — offline
  sandbox renders black cards. Production: localize placeholders (follow-up).
- Next.js dev-tools indicator overlays the العرّاف button bottom-left (dev-only).
- RL bypass header only affects IP-keyed limits, not user-keyed (correct).
- Wallet/cart endpoints poll ~1/s (TanStack refetch) — heavy but harmless.
- Trust score 72→17 recompute = deterministic algorithm (15 verified + 2×1 completed) ✓.
- Services/guest dialogs allow filling before 401 — backend guards; acceptable UX.

### 5. FIXES APPLIED (after this section — see commits)

### 5. FIXES APPLIED — VERIFIED
- **F1 (seed + live)**: كل متجر من الـ6 يملكه بائع مسجّل:
  vendor@standard.dz (دار القصر/usr0003), vendor2 (كوتور/usr0007), vendor3
  (تراث/usr0008), vendor4 (أناقة/usr0004), vendor5 (ستوديو/usr0005),
  vendor6 (غاليري/usr0006) — كلمة vendor123. صفر تكرارات، صفر يتامى.
  ✅ VERIFIED: vendor3 login → /api/vendors/payout-requests shows
  earned=32,400, available=32,400 (the previously-orphaned golden-path payout).
- **F2 (system-view.tsx:218)**: `(r.rate*100)%` → `r.rate%` — ledger now
  renders «عمولة حجز (10%)». ✅ VERIFIED in admin نبض النظام.
- **F3 (seed + live)**: CMS `faq` page added (4 Q/A on escrow, deposit,
  trust score, payments). ✅ VERIFIED: footer link renders content.
- Quality gates: `tsc --noEmit` 0 errors; ESLint 0 errors (18 pre-existing warnings).

### 6. Follow-ups (غير عاجل)
- ~~Localize catalog images (picsum.photos external) for offline/prod.~~
  ✅ **منجز 2026-12-25 (F4)**: 36 صورة مولّدة بالذكاء الاصطناعي في
  `public/images/seed/{categories,vendors,products,artisans}/` (4.7MB)؛
  `prisma/seed.ts` صفر إشارة picsum (82 استبدالاً: 6 فئات، 12 بائعاً،
  40 أساسياً + 11 ثانوياً للمنتجات، 8 حرفيين، 5 باقات)؛ إعادة بذر
  بكامل الجداول الهرمية (scripts/seed-wipe.ts بثلاث مراحل)؛ تحقق حي
  بالمتصفح: كتالوج 20/20، بائعون 6/6، حرفيون 8/8، باقات 5/5 — صفر صورة
  مكسورة، صفر خطأ كونسول.
- ~~Consider front-end login gate on services booking dialog (backend already guards).~~
  ✅ **منجز 2026-12-25**: بوابة أمامية في ServicesView (`session` +
  `onRequireAuth` من page.tsx) — الضيف يحصل على حوار المصادقة الموحد
  بدل حوار الحجز؛ المصادَق يحصل على حوار الحجز. الحارس الخلفي 401 يبقى
  خط الدفاع. تحقق حي بالاتجاهين.
