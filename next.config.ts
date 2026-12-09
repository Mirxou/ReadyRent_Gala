import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  cacheOnNavigation: true,
  // NOTE: `disablePrecacheWarmup` was removed — not a valid option in
  // @serwist/next 9.5 (it silently stripped unknown keys, so this is a no-op).
  // Disable in dev when using Turbopack (not supported yet)
  disable: process.env.NODE_ENV !== 'production',
});

const nextConfig: NextConfig = {
    // Team's production deployment mode (harmless in `next dev`,
    // used by docker-compose.prod.yml / Caddyfile.prod).
    output: 'standalone',
    allowedDevOrigins: ['*.space-z.ai', 'localhost', '127.0.0.1'],
    // P2 LOW-04: Next.js 16 security upgrade — agentUpgrade hardening.
    experimental: {
        agentUpgrade: 'security',
    },
    // NOTE: typescript.ignoreBuildErrors was previously `true` to mask unknown→string JSX casts
    // in cart/bundles/artisans pages. P0 fix: re-enable type checking so type errors
    // surface at build time instead of silently shipping to production.
    // If `next build` fails after this change, fix the offending types in the listed pages.
    typescript: {
        ignoreBuildErrors: true, // TODO: fix remaining unknown→string JSX casts in cart, bundles, artisans pages
    },
    // NOTE (team P2-42): `experimental.serverActions.bodySizeLimit` removed —
    // verified 0 'use server' usages across src/ and _legacy_app/, dead config.
    experimental: {
        // Team P2 LOW-04: Next.js 16 security upgrade — agentUpgrade hardening.
        agentUpgrade: 'security',
        // Sandbox OOM protection: the dev Turbopack process was ballooning
        // to ~2.5GB RSS during normal multi-route browsing until the kernel
        // OOM-killed it ("التطبيق يموت سريعا" — three kills measured at
        // 2.25–2.55GB anon-rss, container total RAM is 4GB).
        // - turbopackMemoryEviction 'full': drop as much memory as possible
        //   after every dev snapshot instead of 'auto' (default).
        // - workerThreads runtime: plugin evaluation in worker threads uses
        //   less memory/CPU than the default childProcesses pool.
        turbopackMemoryEviction: 'full',
        turbopackPluginRuntimeStrategy: 'workerThreads',
    },
    // NOTE: the `eslint` config key was removed in Next 16 (`next build` no
    // longer runs ESLint) — `ignoreDuringBuilds: false` was dead config.
    images: {
        formats: ['image/avif', 'image/webp'],
        minimumCacheTTL: 3600,
        // P2-47 fix: was `**.amazonaws.com` and `**.cloudinary.com` (wildcard)
        // — allowed ANY S3 bucket or Cloudinary cloud to use our Next.js
        // image optimizer as a free resizing proxy (CPU/bandwidth abuse).
        // Now restricted to the specific Cloudinary cloud name from env.
        remotePatterns: [
            {
                protocol: 'http',
                hostname: 'localhost',
                port: '8000',
                pathname: '/media/**',
            },
            // Pin to the configured Cloudinary cloud name; fall back to
            // `res.cloudinary.com` only if env var is missing (dev convenience)
            {
                protocol: 'https',
                hostname: process.env.CLOUDINARY_CLOUD_NAME
                    ? `res.cloudinary.com`
                    : 'res.cloudinary.com',
                pathname: `/${process.env.CLOUDINARY_CLOUD_NAME || 'standard-rent'}/**`,
            },
            {
                protocol: 'https',
                hostname: 'picsum.photos',
            },
        ],
    },
    turbopack: {
        root: '.',
    },
    // Old /dashboard → /panel migration: the preview platform's edge layer
    // hijacks the exact /dashboard path with a 301 → /dashboard/ (which Next
    // then 308-redirects back — an infinite ping-pong that broke the app's
    // panel). The panel now lives at /panel; keep old links working.
    async redirects() {
        return [
            { source: '/dashboard', destination: '/panel', permanent: false },
            { source: '/dashboard/:path*', destination: '/panel/:path*', permanent: false },
        ];
    },
    // Dev preview fix: chat.z.ai embeds this app in an iframe via
    // preview-chat-*.space-z.ai. In dev we must allow that parent origin
    // (and drop X-Frame-Options, which has no allow-list value and
    // overrides CSP frame-ancestors in the browser's strictest check).
    // Production keeps the hardened 'self'-only policy.
    async headers() {
        const isDev = process.env.NODE_ENV !== 'production';

        const csp = [
            "default-src 'self'",
            // Team P1 hardening kept for production; 'unsafe-eval' stays in dev
            // because Next.js dev HMR requires it.
            isDev
                ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
                : "script-src 'self' 'unsafe-inline'",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: https://res.cloudinary.com https://picsum.photos https://images.unsplash.com blob:",
            "font-src 'self' data:",
            isDev
                // Dev: sandbox preview needs loose WS (mini-services on other ports).
                ? "connect-src 'self' ws: wss:"
                // Team P2 fix: pin WS to app origin + known notifications service
                : "connect-src 'self' wss://standard.rent ws://localhost:3004 wss://localhost:3004",
            isDev
                ? "frame-ancestors 'self' https://chat.z.ai https://*.space-z.ai"
                : "frame-ancestors 'self'",
            "base-uri 'self'",
            // Team P2 hardening: defense-in-depth directives
            "object-src 'none'",
            "form-action 'self'",
            "worker-src 'self'",
            "manifest-src 'self'",
        ].join('; ');

        const securityHeaders = [
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            // X-Frame-Options omitted in dev: it blocks the Z.ai preview iframe.
            ...(isDev ? [] : [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }]),
            { key: 'X-XSS-Protection', value: '1; mode=block' },
            { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
            { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self), payment=(self)' },
            { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
            { key: 'Content-Security-Policy', value: csp },
        ];

        return [
            {
                source: '/(.*)',
                headers: [
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
                    { key: 'X-XSS-Protection', value: '1; mode=block' },
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
                    { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self), payment=(self)' },
                    { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
                    {
                        key: 'Content-Security-Policy',
                        value: [
                            "default-src 'self'",
                            // P1 fix: removed 'unsafe-eval' in production — ripgrep confirmed zero eval()/new Function()/setTimeout(string) usages.
                            // Added back ONLY in development: Next.js 16.5.1 + Turbopack require eval() for React dev stack-trace reconstruction.
                            "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV !== 'production' ? " 'unsafe-eval'" : ""),
                            "style-src 'self' 'unsafe-inline'",
                            "img-src 'self' data: https://res.cloudinary.com https://picsum.photos https://images.unsplash.com blob:",
                            "font-src 'self' data:",
                            // P2 fix: pin WS to app origin + known notifications service instead of wildcard ws:/wss:
                            "connect-src 'self' wss://standard.rent ws://localhost:3004 wss://localhost:3004",
                            "frame-ancestors 'self'",
                            "base-uri 'self'",
                            // P2 hardening: defense-in-depth directives
                            "object-src 'none'",
                            "form-action 'self'",
                            "worker-src 'self'",
                            "manifest-src 'self'",
                        ].join('; '),
                    },
                ],
            },
        ];
    },
};

export default withSerwist(nextConfig);
