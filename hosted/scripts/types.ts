/**
 * Writes the Workers' runtime types into hosted/.generated/runtime.d.ts with `wrangler types`, for
 * the compatibility date and flags both Workers run with (workers.config.ts), so they match what
 * workerd gives them, Node.js compatibility included. The bindings are src/env.d.ts's own `Env`.
 * `pnpm run hosted:check` runs it before it checks the types; the file is not committed.
 *   node hosted/scripts/types.ts
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { RUNTIME } from "../workers.config.ts";

const generated = fileURLToPath(new URL("../.generated/", import.meta.url));
const scratch = mkdtempSync(path.join(tmpdir(), "agentic-seo-check-types-"));
const config = path.join(scratch, "wrangler.json");

mkdirSync(generated, { recursive: true });

// Wrangler reads the runtime from a configuration file, and this is all it needs of one.
writeFileSync(
  config,
  JSON.stringify({
    name: "agentic-seo-check-types",
    compatibility_date: RUNTIME.compatibilityDate,
    compatibility_flags: RUNTIME.compatibilityFlags,
  })
);

try {
  const { status, error } = spawnSync(
    "wrangler",
    [
      "types",
      path.join(generated, "runtime.d.ts"),
      "--config",
      config,
      "--include-env=false",
    ],
    {
      stdio: ["ignore", "ignore", "inherit"],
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
  rmSync(scratch, { recursive: true, force: true });
}
