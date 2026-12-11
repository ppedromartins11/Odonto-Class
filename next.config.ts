import type { NextConfig } from "next";

import { buildContentSecurityPolicy } from "./lib/security/content-security-policy";

const contentSecurityPolicy = buildContentSecurityPolicy(
  process.env.NODE_ENV === "development",
  process.env.NEXT_PUBLIC_SUPABASE_URL,
);

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // Evita expor explicitamente "X-Powered-By: Next.js".
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },

          // CSP enforced in every environment; local exceptions only in dev.
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
