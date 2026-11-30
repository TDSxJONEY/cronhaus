import type { NextConfig } from "next";

/**
 * DEMO_MODE builds a static, read-only export (the resume-link move): it renders
 * from fixtures instead of an API, so it can be deployed to a CDN with nothing
 * behind it to attack. Everything else renders normally against the API.
 */
const demoMode = process.env.DEMO_MODE === "true";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A static export has no server; a normal build keeps the standalone output the
  // Docker image is built from.
  output: demoMode ? "export" : "standalone",
  // A static export cannot rewrite paths to a backend it does not have.
  images: demoMode ? { unoptimized: true } : undefined,
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
  },
  webpack: (config) => {
    // The rest of the monorepo compiles under NodeNext, where a relative import
    // of a TypeScript module must be written with its `.js` output name. Teach
    // webpack the same mapping so the whole repo keeps one import convention.
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};

export default nextConfig;