/**
 * The constants the hosted build takes from files the Worker cannot read at run time: the npm
 * package's version (src/version.ts reads it in a bundle) and the rate limits of the Worker
 * (workers.config.ts), which the landing page and the refusals state. alchemy.run.ts hands them to
 * the MCP server's bundler, and site/next.config.ts to the website's, as `define`; the tests take
 * them too.
 */
import { readFileSync } from "node:fs";

import { rateLimitsOf } from "../workers.config.ts";

const hosted = new URL("../", import.meta.url);

/** The Workers: the MCP server's and the website's. */
export type Worker = "mcp" | "site";

export const readVersion = (): string => {
  // SAFETY: npm and pnpm refuse to pack or publish a package.json without a string version.
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", hosted), "utf-8")
  ) as { version: string };

  return manifest.version;
};

/** Each define as the JavaScript expression the bundler substitutes, for `worker`. */
export const defines = (worker: Worker = "mcp") =>
  ({
    "globalThis.AGENTIC_SEO_CHECK_VERSION": JSON.stringify(readVersion()),
    HOSTED_RATE_LIMITS: JSON.stringify(rateLimitsOf(worker)),
  }) satisfies Record<string, string>;

/**
 * The modules only workerd has, which src/state.ts and src/crawls.ts import, and the stand-ins
 * Node takes instead: for the tests that import the Worker's modules (vitest.config.ts) and for
 * the bundle of them scripts/assets.ts reads.
 */
export const WORKERD_STUBS = {
  "cloudflare:workers": new URL("stubs/cloudflare-workers.ts", hosted).pathname,
  "cloudflare:workflows": new URL("stubs/cloudflare-workflows.ts", hosted)
    .pathname,
};
