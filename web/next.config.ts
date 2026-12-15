import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';

// Security headers on every response (#186, from the OWASP ZAP scan). The Content Security Policy needs a fresh
// nonce per page, so it is set in src/proxy.ts instead.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Shared plan links are only ever opened over HTTPS from now on.
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  // The site uses no camera, microphone, location or payment features; turn them off for anything on it.
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
];

const nextConfig: NextConfig = {
  // A self-contained server in .next/standalone, so the Docker image only needs Node to run it.
  output: 'standalone',
  reactCompiler: true,
  // Don't announce "X-Powered-By: Next.js" to scanners.
  poweredByHeader: false,
  // The link preview images (#226) read their fonts from disk; the standalone server must get them too.
  outputFileTracingIncludes: {
    '/opengraph-image': ['./assets/fonts/*'],
    '/plan/\\[token\\]/opengraph-image': ['./assets/fonts/*'],
  },
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
};

export default withSentryConfig(nextConfig, {
  org: 'linkup-yl',
  project: 'linkup-web',
  // Source maps upload only when the build has a token (Dokploy build argument); otherwise the build skips it.
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  silent: !process.env.CI,
  telemetry: false,
});
