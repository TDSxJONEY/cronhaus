import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Standalone output: the Docker image carries only what the server needs, not
  // the whole node_modules tree the build produced.
  output: "standalone",
  // The API is the only external dependency the dashboard has; it is configured
  // at build time so the same image can be pointed at a different backend.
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