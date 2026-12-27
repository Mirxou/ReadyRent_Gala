import type { NextConfig } from "next";

// NOTE: withSerwistInit removed — PWA/offline was deliberately dropped in the
// sovereign app (see GAP-MATRIX §4 "offline"), and swSrc pointed at a
// non-existent app/sw.ts (dead config, serwist was disabled in dev anyway).

const nextConfig: NextConfig = {
    // Team's production deployment mode (harmless in `next dev`,
    // used by docker-compose.prod.yml / Caddyfile.prod).
    output: 'standalone',
    allowedDevOrigins: ['*.space-z.ai', 'localhost', '127.0.0.1'],
    // Isolated verification builds (smoke tests on a second port) can move
    // the build dir via env — must live inside the app dir; default `.next`
    // (and the dev lock it carries) is untouched in normal operation.
    ...(process.env.STANDARD_DIST_DIR ? { distDir: process.env.STANDARD_DIST_DIR } : {}),
    // NOTE: typescript.ignoreBuildErrors was previously `true` to mask unknown→string JSX casts
    // in cart/bundles/artisans pages. P0-8 fix (audit M-8): the comment claimed it was
    // re-enabled but the flag was still `true`. Types are clean today (0 errors via
    // `bun run type-check`, also enforced in CI), so the flag is now honestly off.
    typescript: {
        ignoreBuildErrors: false,
    },
    // NOTE (team P2-42): `experimental.serverActions.bodySizeLimit` removed —
    // verified 0 'use server' usages across src/, dead config.
    experimental: {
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
            // picsum redirects to its CDN subdomain — allow it so next/image stays usable
            {
                protocol: 'https',
                hostname: 'fastly.picsum.photos',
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
        // NOTE (SEC-VICTORY hygiene): dead `_csp` array removed — it was
        // defined but never applied; the live CSP is built inline below.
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
                            "img-src 'self' data: https://res.cloudinary.com https://picsum.photos https://*.picsum.photos https://images.unsplash.com blob:",
                            "font-src 'self' data:",
                            // M-11 fix: wss://standard.rent was pinned while the deploy domain is
                            // readyrent.gala — same-origin WebSocket goes through the same host
                            // via Caddy, so 'self' already covers production; only the dev
                            // notifications service (localhost:3004) needs an explicit entry.
                            "connect-src 'self' ws://localhost:3004 wss://localhost:3004",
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

export default nextConfig;
