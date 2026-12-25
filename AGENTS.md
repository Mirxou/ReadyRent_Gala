<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## House result convention (lib modules)

Fallible lib operations return the house outcome union — `{ ok: true, ...payload } | { ok: false, status?, code?, error }` — as established by `src/lib/bookings/booking-core.ts` (ChargeOutcome/TransitionOutcome/…) and adopted by `src/lib/payments/chargily.ts` (ChargilyCheckoutResult). Rules:
- Discriminate on `ok` so callers get type narrowing; never ship all-optional fields.
- HTTP status lives in route layers, not in domain cores (cores may carry `status` only when the union doubles as an HTTP-shaped outcome, as in booking-core).
- When touching a module that still uses `success/error` flat shapes, migrate it to the house union in the same diff.

## Route auth gate (single source)

Route session+role gating goes through `src/lib/auth-gate.ts` — `requireRole(req, ...roles)` returns the split union `{ ok: true, user } | { ok: false, response }` (401 before 403, unified gate owns both error copies). `session.ts` stays free of HTTP-layer imports. Adopt incrementally per route touch; `requireVendor` (kyb) is a thin wrapper adding its 404 vendor layer. New routes must use the gate, not hand-copied session/role blocks.

## Dependency overrides (package.json)

JSON can't carry comments, so the "why" lives here. `browserslist ^4.29.2` — security floor forced over a transitive stale pin (audit hygiene). `sharp ^0.35.5` — dedupe: multiple major versions were resolved transitively and bloated install size. Removed in W26 (were silent transitive forces): `deepmerge-ts` (fought `@prisma/config`'s pinned 7.1.5 for no consumer benefit) and `zod` (no direct import in src; `eslint-plugin-react-hooks` already accepts `^3.25.0 || ^4.0.0`). New overrides need a reason recorded here in the same diff.

## Client fetch convention (views)

View-layer HTTP goes through `src/lib/api-client.ts` — `apiGet<T>(url)` / `apiSend<T>(url, method, body?)` return the house union `{ ok: true, data, status } | { ok: false, error, status }`. No caching, no framework — one JSON/error-parsing convention shared with the route layers. Migrate incrementally: every wave rewires the call sites it touches; new view fetches must use the client, not raw `fetch`. Network failures surface as `{ ok: false, error: "تعذّر الاتصال بالخادم", status: 0 }` — views may translate that into their own Arabic UX copy.

## API resource addressing rule

Two allowed mutation styles — anything else needs a documented reason:
1. Resource-targeted single mutations: `[id]` path segment carries the identifier (e.g. `PATCH /api/reviews/[id]`), action/intent stays in the body.
2. Action-dispatch POSTs: reserved for genuine multi-action dashboards only (`/api/vendors/dashboard`, `/api/identity`) where one endpoint fronts many state machines.
Never put the resource id in the body when a path segment could carry it.

## Mutation success envelope rule

One predictable success body for all POST/PATCH/DELETE routes — no per-verb keys:
- Mutations with no domain data to return: `{ ok: true }` (e.g. logout، notifications DELETE، waitlist DELETE، cart item DELETE).
- Mutations carrying domain data: `{ ok: true, ...data }` (e.g. products DELETE يعيد `{ ok: true, id }`).
- الأسماء الفعلية لكل فعل (`{ removed: true }`، `{ deleted: true }`...) مرفوضة — شكل النجاح واحد، المتغير هو البيانات لا المفتاح.

## Tri-state result extension rule (امتداد مسموح)

اتحاد `ok` الثنائي هو السائد لكل عمليات الفشل المحتمل، لكن النتائج **ثلاثية الحالات** فعلاً
لا تُسقط عليه دون فقدان الدلالة. الامتداد المسموح: تمييز على `outcome` بحالات مسماة —
النموذج المرجعي `SettleResult` في `lib/payments/settle.ts`:
`settled` (نجاح جديد) / `already_settled` (إقرار idempotent لإعادة تشغيل webhook — ليس خطأ ولا نجاحاً جديداً) / `not_settleable` (انتقال حالة مرفوض).
قاعدة التطبيق: ثلاثية الحالات ومقابلات idempotent → `outcome`؛ ما دونها → اتحاد `ok`.
أي `outcome` جديد يحتاج الأسباب الثلاثة موثقة في تعريفه.


## Run path rule (مسار التشغيل المرجعي)

مسارا تشغيل مرجعيان حصراً — لا حلقات إعادة تشغيل مكررة في الجذر:
- **الإنتاج**: `entrypoint.sh` (نقطة دخول الحاوية في Dockerfile — db push ثم start).
- **التطوير**: `dev-watchdog.sh` (فحص /api/health كل 60ث، إعادة إقلاع بعد فشلين — يشمل خدمة الإشعارات المصغرة).
أي سكربت إبقاء حي جديد يذهب إلى scripts/ops/ باسم يصرّح بهدفه، ولا يُستنسخ نمط `while true; do restart` في الجذر.

## سياسة الإشعارات في مسارات المال (money-path notification policy)

الإشعار ليس مالاً: `notification.create` في مسارات المال (تسوية الدفعات، سداد الحجز
من المحفظة، إلغاء/استرداد) يكون **best-effort خارج المعاملة** مع
`.catch((e) => logger.error(...))`. لا يُضعف فشل الإشعار التسوية المالية أبداً،
ولا يُحتجز داخل `db.$transaction` (احتجازه يفسد الأثر المالي عند فشله).
الإشعارات داخل المعاملات مسموحة فقط إذا كانت بيانات النتيجة غير متاحة بعد الالتزام.

## Component homes (placement rule)

Two component homes with a fixed split — new components follow it:
1. `src/components/ui/` — shadcn/ui primitives only (CLI-pinned path; regenerated/updated by the shadcn CLI — never hand-place app components there).
2. `src/shared/components/sovereign/` — app-branded composites (SovereignButton, GlassPanel, SovereignRadar…) built on top of the primitives.

Rule of thumb: generic, theme-less building block → ui primitive; branded, domain-voiced composition → sovereign composite. Strays (admin-owned panels) live beside their domain (views/admin/) not in either home.

## View decomposition policy (opportunistic)

One tab subsystem = one parent view file + private `views/<name>/` subfolder for extracted sections (contracts, disputes, vendor, admin, product-dialog pattern). Views are decomposed opportunistically — the next time a large view is touched for other reasons, extract its distinct sections; do NOT batch-refactor untouched views. Current largest files (product-dialog, system-view, bookings-view, disputes-view, wallet-view) are the extraction candidates as they get touched.
