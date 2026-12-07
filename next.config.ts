import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  cacheOnNavigation: true,
  disablePrecacheWarmup: true,
  // Disable in dev when using Turbopack (not supported yet)
  disable: process.env.NODE_ENV !== 'production',
});

const nextConfig: NextConfig = {
    allowedDevOrigins: ['*.space-z.ai', 'localhost', '127.0.0.1'],
    // Dev badge (bottom-left) covered the floating Oracle AI button in the
    // preview panel — disable the indicator so the FAB stays clickable.
    devIndicators: false,
    typescript: {
        ignoreBuildErrors: true, // TODO: fix remaining unknown→string JSX casts in cart, bundles, artisans pages
    },
    experimental: {
        serverActions: {
            bodySizeLimit: '256kb',
        },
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
    images: {
        formats: ['image/avif', 'image/webp'],
        minimumCacheTTL: 3600,
        remotePatterns: [
            {
                protocol: 'http',
                hostname: 'localhost',
                port: '8000',
                pathname: '/media/**',
            },
            {
                protocol: 'https',
                hostname: '**.amazonaws.com',
            },
            {
                protocol: 'https',
                hostname: '**.cloudinary.com',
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
            "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: https://res.cloudinary.com https://picsum.photos https://images.unsplash.com blob:",
            "font-src 'self' data:",
            "connect-src 'self' ws: wss:",
            isDev
                ? "frame-ancestors 'self' https://chat.z.ai https://*.space-z.ai"
                : "frame-ancestors 'self'",
            "base-uri 'self'",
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
                headers: securityHeaders,
            },
        ];
    },
};

export default withSerwist(nextConfig);
