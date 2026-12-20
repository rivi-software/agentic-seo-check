/**
 * Wrangler's configuration of each Worker, written from workers.config.ts with the same bindings
 * Alchemy deploys them with (alchemy.run.ts), for what runs them without Alchemy: the tests in
 * workerd (test/worker.test.ts, through `unstable_startWorker`) and the bundle check of
 * `pnpm run hosted:build` (scripts/build.ts). Locally, Wrangler gives the databases, the bucket and
 * the namespace stand-ins of its own.
 *
 * The MCP server's Worker is bundled from src/index.ts. The website's is the Worker OpenNext built
 * from the Next.js app (`pnpm run hosted:build`, which `hosted:verify` runs before the tests), or
 * one this module builds when there is none.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ACCOUNTS_FROM,
  CRAWLS_WORKFLOW,
  DAILY_CRON,
  RATE_LIMIT_PERIOD,
  RATE_LIMITS,
  RESOURCES,
  RUNTIME,
  SERVER_NAME,
  SERVER_VARS,
  SITE_NAME,
  SITE_RATE_LIMITS,
  SITE_VARS,
  STATE_CLASS,
} from "../workers.config.ts";
import type { RateLimitSpec } from "../workers.config.ts";
import { defines } from "./defines.ts";
import type { Worker } from "./defines.ts";

const hosted = (relative: string): string =>
  fileURLToPath(new URL(`../${relative}`, import.meta.url));

/** The website's Worker and its files, as OpenNext builds them. */
const SITE_WORKER = hosted("site/.open-next/worker.js");
const SITE_ASSETS = hosted("site/.open-next/assets");

/** The module the packages behind rendering and Lighthouse resolve to (src/unavailable.ts). */
const UNAVAILABLE = hosted("src/unavailable.ts");

const ratelimits = (limits: Record<string, RateLimitSpec>) =>
  Object.entries(limits).map(([name, { namespaceId, limit }]) => ({
    name,
    namespace_id: namespaceId,
    simple: { limit, period: RATE_LIMIT_PERIOD },
  }));

/** What both Workers bind, as Wrangler names it. */
const shared = {
  compatibility_date: RUNTIME.compatibilityDate,
  compatibility_flags: [...RUNTIME.compatibilityFlags, "nodejs_compat"],
  analytics_engine_datasets: [
    { binding: "CALLS", dataset: RESOURCES.CALLS.dataset },
  ],
  r2_buckets: [
    {
      binding: "SHARED_REPORTS",
      bucket_name: RESOURCES.SHARED_REPORTS.name,
    },
  ],
  d1_databases: (["ACCOUNTS", "WAITLIST"] as const).map((binding) => ({
    binding,
    database_name: RESOURCES[binding].name,
    database_id: RESOURCES[binding].id,
    migrations_dir: hosted(RESOURCES[binding].migrations),
  })),
  send_email: [{ name: "EMAIL", allowed_sender_addresses: [ACCOUNTS_FROM] }],
};

const CONFIGS = {
  mcp: () => ({
    name: SERVER_NAME,
    main: hosted("src/index.ts"),
    ...shared,
    vars: SERVER_VARS,
    ratelimits: ratelimits(RATE_LIMITS),
    kv_namespaces: [{ binding: "OAUTH_KV", id: RESOURCES.OAUTH_KV.id }],
    durable_objects: {
      bindings: [{ name: "STATE", class_name: STATE_CLASS }],
    },
    migrations: [{ tag: "v1", new_sqlite_classes: [STATE_CLASS] }],
    workflows: [
      {
        binding: "CRAWLS",
        name: CRAWLS_WORKFLOW.name,
        class_name: CRAWLS_WORKFLOW.className,
      },
    ],
    browser: { binding: "BROWSER" },
    triggers: { crons: [DAILY_CRON] },
    assets: {
      directory: hosted(".generated/assets"),
      binding: "ASSETS",
      run_worker_first: true,
    },
    define: defines("mcp"),
    alias: {
      playwright: UNAVAILABLE,
      lighthouse: UNAVAILABLE,
      "lighthouse/core/config/desktop-config.js": UNAVAILABLE,
      "chrome-launcher": UNAVAILABLE,
    },
  }),
  site: () => ({
    name: SITE_NAME,
    main: SITE_WORKER,
    ...shared,
    vars: SITE_VARS,
    ratelimits: ratelimits({ ...RATE_LIMITS, ...SITE_RATE_LIMITS }),
    durable_objects: {
      bindings: [
        { name: "STATE", class_name: STATE_CLASS, script_name: SERVER_NAME },
      ],
    },
    // The fixed files and Next.js's own first, as alchemy.run.ts serves them.
    assets: { directory: SITE_ASSETS, binding: "ASSETS" },
    // OpenNext's Worker binds itself, for the revalidation it does not do here.
    services: [{ binding: "WORKER_SELF_REFERENCE", service: SITE_NAME }],
  }),
};

/** Builds the website with OpenNext, as Alchemy does. */
export const buildSite = (): void => {
  const { status } = spawnSync(
    "pnpm",
    [
      "--dir",
      hosted("site"),
      "exec",
      "opennextjs-cloudflare",
      "build",
      "--skipWranglerConfigCheck",
    ],
    { stdio: "inherit" }
  );

  if (status !== 0) {
    throw new Error("The website's OpenNext build failed.");
  }
};

/** Builds the website, unless a build is there already. */
const ensureSiteBuild = (): void => {
  if (!existsSync(SITE_WORKER)) {
    buildSite();
  }
};

/** Builds the files the MCP server's Worker binds as ASSETS (scripts/assets.ts). */
const ensureServerAssets = (): void => {
  const { status } = spawnSync(
    process.execPath,
    [hosted("scripts/assets.ts"), ".generated/assets"],
    { stdio: "inherit" }
  );

  if (status !== 0) {
    throw new Error("The fixed files failed to build.");
  }
};

/**
 * Writes Wrangler's configuration of `worker` into a directory of its own and answers its path,
 * after the build it needs.
 */
export const wranglerConfig = (worker: Worker): string => {
  if (worker === "site") {
    ensureSiteBuild();
  } else {
    ensureServerAssets();
  }

  const directory = mkdtempSync(
    path.join(tmpdir(), `agentic-seo-check-${worker}-`)
  );

  const file = path.join(directory, "wrangler.json");
  writeFileSync(file, JSON.stringify(CONFIGS[worker](), null, 2));

  return file;
};
