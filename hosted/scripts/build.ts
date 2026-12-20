/**
 * Builds both Workers as a deploy builds them, without deploying: the website with OpenNext, as
 * Alchemy runs it, and the MCP server's bundle with Wrangler's `deploy --dry-run` from the same
 * bindings (wrangler-config.ts), so a Node-only import or a missing module fails here, in CI,
 * rather than in the deploy. `pnpm run hosted:build` runs it; `hosted:verify` runs it before the
 * tests, which start the website from this build.
 *   node hosted/scripts/build.ts
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { buildSite, wranglerConfig } from "./wrangler-config.ts";

buildSite();

const outdir = mkdtempSync(path.join(tmpdir(), "agentic-seo-check-bundle-"));

try {
  const { status, error } = spawnSync(
    "wrangler",
    [
      "deploy",
      "--dry-run",
      "--outdir",
      outdir,
      "--config",
      wranglerConfig("mcp"),
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        WRANGLER_HIDE_BANNER: "true",
      },
    }
  );

  if (error) {
    throw error;
  }

  process.exitCode = status ?? 1;
} finally {
  rmSync(outdir, { recursive: true, force: true });
}
