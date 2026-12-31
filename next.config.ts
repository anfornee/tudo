import { randomUUID } from "node:crypto";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_TUDO_BUILD_ID: process.env.VERCEL_DEPLOYMENT_ID ?? randomUUID(),
  },
  outputFileTracingIncludes: {
    "/night-city/v1/**": ["./data/night-city/v1.bin"],
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
