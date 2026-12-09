/**
 * The constants the hosted build takes from files the Worker cannot read at run time: the npm
 * package's version (src/version.ts reads it in a bundle) and the rate limits of the Worker's
 * configuration (mcp/cloudflare.config.ts, or the website's site/cloudflare.config.ts), which the
 * landing page and the refusals state. Each Worker's wrangler.config.ts hands them to Wrangler as
 * `define` (shared-build.config.ts), as the tests do.
 */
import { readFileSync } from "node:fs";

import server from "../mcp/cloudflare.config.ts";
import site from "../site/cloudflare.config.ts";

const hosted = new URL("../", import.meta.url);

/** The Workers, each in a directory of hosted/ named so: the MCP server's and the website's. */
export const WORKERS = { mcp: server, site } as const;

export type Worker = keyof typeof WORKERS;

export const isWorker = (name: string): name is Worker =>
  Object.hasOwn(WORKERS, name);

/** A Worker's configuration, as cf reads it. */
export const readConfig = <W extends Worker>(
  worker: W
): (typeof WORKERS)[W]["worker"] => WORKERS[worker].worker;

/** The rate limits of a Worker by binding name: requests allowed per period in seconds. */
export type RateLimits = Record<string, { limit: number; period: number }>;

export const readRateLimits = (worker: Worker = "mcp"): RateLimits =>
  Object.fromEntries(
    Object.entries(readConfig(worker).env).flatMap(([name, binding]) =>
      binding.type === "rate-limit"
        ? [
            [
              name,
              { limit: binding.simple.limit, period: binding.simple.period },
            ],
          ]
        : []
    )
  );

export const readVersion = (): string => {
  // SAFETY: npm and pnpm refuse to pack or publish a package.json without a string version.
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", hosted), "utf-8")
  ) as { version: string };

  return manifest.version;
};

/** Each define as the JavaScript expression Wrangler substitutes, for `worker`. */
export const defines = (worker: Worker = "mcp") =>
  ({
    "globalThis.AGENTIC_SEO_CHECK_VERSION": JSON.stringify(readVersion()),
    HOSTED_RATE_LIMITS: JSON.stringify(readRateLimits(worker)),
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
