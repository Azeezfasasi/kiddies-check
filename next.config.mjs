import withPWA from 'next-pwa';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lint runs separately (`npm run lint`) so existing lint errors can't block
  // a production build. TypeScript type errors still fail the build.
  eslint: {
    ignoreDuringBuilds: true,
  },

  // Image optimization
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
        pathname: '/**',
      },
    ],
    // Cache optimized images for better SEO performance
    formats: ['image/avif', 'image/webp'],
  },

  // SEO Headers
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-XSS-Protection',
            value: '1; mode=block',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=(), interest-cohort=()',
          },
        ],
      },
      // Let external Swagger tools (e.g. petstore.swagger.io, editor.swagger.io) load the spec
      {
        source: '/swagger.json',
        headers: [
          {
            key: 'Access-Control-Allow-Origin',
            value: '*',
          },
        ],
      },
      // Cache static assets longer
      {
        source: '/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      // Cache images
      {
        source: '/images/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=604800',
          },
        ],
      },
    ];
  },

  // Redirects for SEO
  async redirects() {
    return [
      // Add any redirects here to prevent 404s
      // Example: {
      //   source: '/old-page',
      //   destination: '/new-page',
      //   permanent: true,
      // },
    ];
  },

  // Rewrites
  async rewrites() {
    return {
      beforeFiles: [
        // Rewrites for API routes
      ],
    };
  },
};

const isDevelopment = process.env.NODE_ENV !== 'production';

export default isDevelopment ? nextConfig : withPWA({
  dest: 'public',
  // Registered by src/components/PWARegister.ts
  register: false,
  skipWaiting: true,
  sw: 'sw.js',
  // next-pwa 5 lists this App Router file for caching, but it isn't served: the 404 stopped the
  // service worker from installing at all
  buildExcludes: [/app-build-manifest\.json$/],
  fallbacks: {
    document: '/offline.html',
  },
  // Don't reload pages when the signal returns (attendance marked offline sends by itself)
  reloadOnOnline: false,
  disable: false,
  runtimeCaching: [
    {
      // Pages and files, so the app opens with no signal. Not /api/: personal data stays off the
      // phone's cache (the attendance page keeps its own trimmed copy for offline marking)
      urlPattern: /^https?:\/\/[^/]+\/(?!api\/).*/,
      handler: 'NetworkFirst',
      options: {
        cacheName: 'offlineCache',
        expiration: {
          maxEntries: 200,
        },
      },
    },
  ],
})(nextConfig);
