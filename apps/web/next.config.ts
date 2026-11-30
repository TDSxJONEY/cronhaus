import path from "node:path";
import type { NextConfig } from "next";

/**
 * DEMO_MODE builds a static, read-only export (the resume-link move): it renders
 * from fixtures instead of an API, so it can be deployed to a CDN with nothing
 * behind it to attack. Everything else renders normally against the API.
 */
const demoMode = process.env.DEMO_MODE === "true";

/**
 * A webpack plugin that swaps a module for another one.
 *
 * Next refuses to build a static export that contains any server action, and the
 * check is on the compiled graph rather than on whether anyone calls it — so the
 * actions module has to be *absent*, not merely unreachable. This rewrites the
 * resolver's request for it to the read-only stub, in both the server and the
 * client compilation, which is what removes it from the graph.
 *
 * Hand-rolled rather than imported because webpack is vendored inside Next and
 * is not a dependency of this app; the hook it uses (`beforeResolve`) is a
 * long-stable part of webpack's plugin API, which is what makes it safe to lean
 * on here.
 */
function replaceModule(request: RegExp, target: string): { apply: (compiler: unknown) => void } {
  return {
    apply(compiler: unknown) {
      const factory = (compiler as {
        hooks: {
          normalModuleFactory: {
            tap: (name: string, fn: (factory: { hooks: { beforeResolve: { tap: (n: string, fn: (result: { request: string }) => void) => void } } }) => void) => void;
          };
        };
      }).hooks.normalModuleFactory;

      factory.tap("CronhausDemoMode", (normalModuleFactory) => {
        normalModuleFactory.hooks.beforeResolve.tap("CronhausDemoMode", (result) => {
          if (request.test(result.request)) {
            result.request = target;
          }
        });
      });
    },
  };
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A static export has no server; a normal build keeps the standalone output the
  // Docker image is built from.
  output: demoMode ? "export" : "standalone",
  // A static export cannot rewrite paths to a backend it does not have.
  images: demoMode ? { unoptimized: true } : undefined,
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
    // The public name is what reaches the browser bundle, and the demo banner
    // and the read-only buttons are client components — the browser has to know
    // which build it is running. Next inlines only `NEXT_PUBLIC_*` client-side,
    // so the plain name is for the server and this one is for everything.
    ...(demoMode ? { NEXT_PUBLIC_DEMO_MODE: "true" } : {}),
  },
  webpack: (config, { dir }) => {
    // The rest of the monorepo compiles under NodeNext, where a relative import
    // of a TypeScript module must be written with its `.js` output name. Teach
    // webpack the same mapping so the whole repo keeps one import convention.
    config.resolve!.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };

    if (demoMode) {
      config.plugins!.push(
        replaceModule(/actions\.js$/, path.resolve(dir, "src/app/actions.stub.ts")),
      );
      // `dynamic` must be a literal, so the live dashboard's "force-dynamic"
      // cannot be switched off by expression in the same source. One loader,
      // registered only here, removes it for the export build — see
      // scripts/static-pages-loader.cjs for why this is the smallest honest fix.
      config.module!.rules!.push({
        enforce: "pre",
        test: /page\.tsx$/,
        include: path.resolve(dir, "src/app"),
        use: [{ loader: path.resolve(dir, "scripts/static-pages-loader.cjs") }],
      });
    }
    return config;
  },
};

export default nextConfig;