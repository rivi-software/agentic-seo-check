/**
 * The website's Next.js configuration (issue #39). Alchemy builds it with OpenNext and deploys it as
 * the Worker agentic-seo-check-site (../../alchemy.run.ts). The pages and routes are in app/; what
 * they render and answer is the Worker's own code in ../src/site/, shared with the MCP server's
 * Worker and tested in Node.
 *
 * The build runs webpack (`next build --webpack`, open-next.config.ts), not Turbopack: the share
 * image needs resvg's WebAssembly as a compiled module, which only webpack's externals leave to
 * the Worker's bundler.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

import { defines, WORKERD_STUBS } from "../scripts/defines.ts";

const require = createRequire(import.meta.url);

/** The module that stands in for the packages behind rendering and Lighthouse (src/unavailable.ts). */
const UNAVAILABLE = fileURLToPath(
  new URL("../src/unavailable.ts", import.meta.url)
);

/** The repository's root, which Next traces files from: the Worker imports ../../src/. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/**
 * Left to the Worker's bundler: a `.wasm?module` import, which it bundles as a compiled module
 * (src/ui/share-image.ts). The WebAssembly's path is absolute, so that OpenNext's bundle, written
 * elsewhere, still finds it. Any other module is webpack's to bundle.
 */
const workerExternals = ({
  request,
}: {
  request?: string;
}): Promise<string | undefined> =>
  Promise.resolve(
    request?.endsWith(".wasm?module")
      ? `module ${require.resolve(request.slice(0, -"?module".length))}?module`
      : undefined
  );

const config: NextConfig = {
  // The Worker's code is in ../src/ and the package's in ../../src/.
  experimental: { externalDir: true },
  outputFileTracingRoot: ROOT,
  // A page's address is the one it was linked at: no redirect adds or drops a slash.
  skipTrailingSlashRedirect: true,
  // The headers say nothing of the framework.
  poweredByHeader: false,
  // The pages carry their own ETag where they keep an address (src/fresh.ts).
  generateEtags: false,
  // `pnpm run verify` lints and checks the types of everything, this app included.
  typescript: { ignoreBuildErrors: true },
  webpack: (
    webpack,
    { isServer, webpack: { DefinePlugin, NormalModuleReplacementPlugin } }
  ) => {
    webpack.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
    };
    webpack.resolve.alias = {
      ...webpack.resolve.alias,
      // `$`: the name alone, as esbuild's alias matches it; a subpath has its own line.
      playwright$: UNAVAILABLE,
      lighthouse$: UNAVAILABLE,
      "lighthouse/core/config/desktop-config.js$": UNAVAILABLE,
      "chrome-launcher$": UNAVAILABLE,
    };
    webpack.module.rules.push({
      // The fonts of a shared result's image, as data: URLs (src/ui/share-image.ts).
      test: /\.ttf$/u,
      // "asset" with every file inlined: Next.js gives asset modules a filename, which
      // "asset/inline" refuses.
      type: "asset",
      parser: { dataUrlCondition: () => true },
    });
    // `new URL(…, import.meta.url)` and `createRequire(…).resolve(…)` stay code, as in the
    // Worker's other bundles: the package's own lookups (src/telemetry/exceptions.ts,
    // src/core/render.ts) find no file in a bundle, and say so.
    webpack.module.parser = {
      ...webpack.module.parser,
      javascript: {
        ...webpack.module.parser?.javascript,
        url: false,
        createRequire: false,
      },
    };
    webpack.plugins.push(
      new DefinePlugin(defines("site")),
      // The website imports the modules that define the MCP server's Durable Object and Workflow
      // for what else they export, and never runs either class: the stand-ins Node's tests use
      // define them, so Next.js's build, which loads each route in Node, can too. A plugin, not an
      // alias: webpack refuses a `cloudflare:` scheme before it reads an alias.
      ...Object.entries(WORKERD_STUBS).map(
        ([module, stub]) =>
          new NormalModuleReplacementPlugin(
            new RegExp(`^${module}$`, "u"),
            (resource: { request: string }) => {
              resource.request = stub;
            }
          )
      )
    );

    if (isServer) {
      webpack.externals = [
        ...[webpack.externals ?? []].flat(),
        workerExternals,
      ];
    }

    return webpack;
  },
};

export default config;
