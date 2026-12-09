import type { NodeOptions } from "@sentry/nextjs";

/**
 * STANDARD.Rent — Sentry server-side configuration.
 *
 * Initialised in `instrumentation.ts` `register()` (Next.js instrumentation
 * hook, runs once when the server starts). Only enabled when `SENTRY_DSN` is
 * set, so local development without a Sentry project is a no-op.
 */
export const server: NodeOptions = {
  dsn: process.env.SENTRY_DSN,
  tracesSampleRate:
    process.env.NODE_ENV === "production" ? 0.1 : Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 1.0),
  environment: process.env.NODE_ENV ?? "development",
  release: process.env.SENTRY_RELEASE,
  enabled: Boolean(process.env.SENTRY_DSN),
};
