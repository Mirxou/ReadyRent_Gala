import type { BrowserOptions } from "@sentry/nextjs";

/**
 * STANDARD.Rent — Sentry client-side (browser) configuration.
 *
 * Imported by the client entry / Sentry client wrapper. Only enabled when
 * `NEXT_PUBLIC_SENTRY_DSN` is set (public DSN is safe to expose to browsers).
 */
export const client: BrowserOptions = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate:
    process.env.NODE_ENV === "production" ? 0.1 : Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 1.0),
  environment: process.env.NODE_ENV ?? "development",
  release: process.env.SENTRY_RELEASE,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
};
