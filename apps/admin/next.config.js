/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: [
    "@caribbean/ui",
    "@caribbean/design-system",
    "@caribbean/payments",
    "@caribbean/ai",
    "@caribbean/database",
    "@caribbean/analytics",
    "@caribbean/trust-safety",
  ],
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
