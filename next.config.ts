import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
      {
        protocol: "http",
        hostname: "**",
      },
    ],
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 60 * 60 * 24 * 365, // 1 year
    dangerouslyAllowSVG: true,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
  turbopack: {
    resolveAlias: {
      // Kira's built-in voice ships Emscripten code with Node-only `require("fs")` branches.
      fs: { browser: './src/lib/empty-module.ts' },
    },
  },
  experimental: {
    optimizePackageImports: [
      'lucide-react',
      'framer-motion',
      '@stripe/react-stripe-js',
      '@stripe/stripe-js',
      'react-hot-toast',
      '@headlessui/react',
      '@heroicons/react',
    ],
    optimizeCss: true,
    serverActions: {
      bodySizeLimit: '2mb',
    },
    ppr: false, // Disable partial prerendering for simpler build
    optimizeServerReact: true,
  },
  serverExternalPackages: ['@prisma/client', 'bcryptjs', 'pdfkit', 'cloudinary', 'geoip-country'],
  compiler: {
    // Keep console.error/warn in production so Railway logs show real failures.
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },
  poweredByHeader: false,
  reactStrictMode: true,
  compress: true,
  output: 'standalone',
  // The standalone tracer copies sharp's JS but misses its native libvips binary
  // (libvips-cpp.so), so image resizing in /api/media and uploads failed on Railway.
  outputFileTracingIncludes: {
    '/api/**': ['./node_modules/sharp/**/*', './node_modules/@img/**/*'],
    // geoip-country reads its IP database files from disk at runtime.
    '/api/geo': ['./node_modules/geoip-country/**/*'],
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  logging: {
    fetches: {
      fullUrl: false,
    },
  },
  redirects: async () => {
    return [
      {
        source: '/p/:id',
        destination: '/products/:id',
        permanent: true,
      },
    ];
  },
  headers: async () => {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // Files in /public only. Pages keep Next's own headers: caching them in the browser
        // hid new coupons and offers for an hour. /api/media/* sets its own cache.
        source: '/:path((?!api/|_next/).*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|mp4|webm))',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        // Agent Kira's voice assistant needs the microphone; the storefront keeps it blocked.
        // (Later entries override earlier ones for the same header key.)
        source: '/ueadmin/:path*',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
        ],
      },
      {
        // Data APIs must never be cached. /api/media/* (bucket images) is excluded:
        // that route sets its own long-lived Cache-Control, which this rule would override.
        source: '/api/:path((?!media/).*)',
        headers: [
          { key: 'Cache-Control', value: 'no-store, private' },
        ],
      },
      {
        source: '/_next/static/(.*)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
    ];
  },
};

export default nextConfig;
