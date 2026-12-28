# ReadyRent Gala (STANDARD)

**Arabic-first rental marketplace for Algeria with a digital escrow core.**
Tenants rent real items (couture, suits, equipment) with payment held in escrow until hand-back; verified vendors get listings, a wallet, payouts, and moderation tooling. One Next.js application, one strict money model, a dual-database strategy (SQLite in development, PostgreSQL for production), and a calendar pinned to Africa/Algiers.

## Status — Phases A → K complete

| Phase | Commit | Scope |
| --- | --- | --- |
| A | `bb86fa3` | Money single-source-of-truth + booking state machine (W-1 fix) |
| B | `a997a98` | Ledger migration to `postMoneyEvent` + schema hardening + CI wiring |
| C | `8feaedc` | Frontend truth unification (S1–S7) + AbortController everywhere |
| D | `2dc2c28` | Observability (`x-request-id`) + sweep hardening + PG portability prep |
| E | `759c3c6` | Money loop completion: bundle payout destination, wallet withdraw queue, dispute–money linkage |
| F | `b33e641` | Security, privacy, recovery & legal truth (EXIF strip, HTML escape, `/reset-password`, data export/anonymization) |
| G | `9d2f36e` | URL routing, deep links, SSR product pages (og:image + canonical), SEO |
| H | `c500c07` | Insurance claims lifecycle with atomic wallet payout |
| I | `9ad9a9c` | PostgreSQL cutover prep: provider-aware search, BigInt schema sibling, prod config hygiene |
| J | `41713d4` | Returns adjudication lifecycle + SSR blog/CMS routes with safe server rendering |
| K | *(this branch)* | Visual honesty: live platform stats (`/api/stats`), live reviews feed, this README |

## Stack

- **Next.js 16** (App Router) + React 19 + TypeScript — RTL Arabic UI, lazily split views
- **Prisma 6** — `prisma/schema.prisma` (SQLite, development) kept in lockstep with `prisma/schema.postgresql.prisma` (PostgreSQL sibling, BigInt-mapped money columns)
- **Bun** — runtime, package manager, unit-test runner
- **Chargily Pay** — payment gateway with verified webhooks
- **Tailwind CSS + Radix UI** — sovereign glass/gold design system
- **Caddy** — production reverse proxy (`Caddyfile.prod`)

## The money model — read this first

- `postMoneyEvent` (in `src/lib/money/`) is the **only** writer of wallet balances and ledger entries. There are no raw balance writes anywhere in the codebase.
- Every adjudication flow (disputes, wallet withdrawals, insurance claims, returns) uses **CAS atomic claims** — `updateMany({ where: { id, status: current } })` — so two admins cannot double-resolve.
- `scripts/check-money-invariants.mjs` is the invariant gate; it must always PASS before any merge.

## Getting started

```bash
bun install
bun run dev              # self-heal + next dev on :3000 (demo seed respawns when the DB is empty)
bun run db:seed          # manual reseed
bun bootstrap-admin.mjs  # promote BOOTSTRAP_ADMIN_EMAIL to admin
```

Development secrets are restored automatically by `scripts/self-heal.sh` (dev-only `NEXTAUTH_SECRET`, local `DATABASE_URL`). The demo seed is **refused in production** unless `SEED_DEMO=true` is set explicitly.

## Verification gates (green at every phase merge)

```bash
bun run lint                                                  # 0 errors (34 inherited warnings)
bun run type-check                                            # tsc --noEmit → exit 0
bun test tests/unit/                                          # 188+ unit tests
bun scripts/check-money-invariants.mjs                        # PASS
bunx prisma validate                                          # SQLite schema
bunx prisma validate --schema=prisma/schema.postgresql.prisma  # PostgreSQL sibling
```

## Layout

```
src/app/          routes — api/* (money, adjudication, auth, stats), products/[id],
                  blog/[slug], cms/[slug], sitemap.ts
src/lib/          money/ (postMoneyEvent), returns/, insurance/, disputes/,
                  escape-html.ts, cms-content.ts, date.ts (Algiers calendar),
                  keyed-lock.ts, scheduler.ts
src/views/        client view system — catalog, bookings, admin queues
tests/unit/       pure-function unit tests (bun test)
scripts/          check-money-invariants, backup-sqlite, self-heal, test-e2e
docs/             POSTGRES_CUTOVER_RUNBOOK.md + production-plan/00–09
```

## Security & privacy

- EXIF/GPS metadata stripped at every upload boundary (`src/lib/kyc/upload-guard.ts`, KYB, identity submission, booking media).
- All user-authored text escaped server-side (`src/lib/escape-html.ts`); CMS pages render through DOMPurify — no raw HTML anywhere.
- Audit logs are masked (`src/lib/audit-masking.ts`); members can export or anonymize their data (Phase F).
- Every response carries `x-request-id` for support traceability; `/api/health` probes a real table, not just `SELECT 1`.
- Booking/sweep calendar pinned to **Africa/Algiers** (`algiersTodayISO`) — no UTC midnight drift.

## PostgreSQL cutover

Development runs on SQLite; the production schema is maintained byte-compatible in `prisma/schema.postgresql.prisma` (44 models, BigInt-mapped money columns). The full switchover procedure — env, migration, verification, rollback — lives in [docs/POSTGRES_CUTOVER_RUNBOOK.md](docs/POSTGRES_CUTOVER_RUNBOOK.md).

## Operations

- `GET /api/health` — schema-aware health probe consumed by `dev-watchdog.sh` and the Docker healthcheck.
- `scripts/backup-sqlite.mjs` — database backup.
- Docker deployment: `Dockerfile` + `docker-compose.prod.yml` + `entrypoint.sh`; TLS via `Caddyfile.prod`.
- Environment contract documented in `.env.example`.
