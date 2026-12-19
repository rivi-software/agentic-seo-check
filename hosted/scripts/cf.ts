/**
 * Runs cf, Cloudflare's CLI, on the MCP server's Worker or the website's: in hosted/mcp/ or
 * hosted/site/, where their configurations are. The `hosted:*` and `site:*` scripts of
 * package.json go through it.
 *   node hosted/scripts/cf.ts mcp deploy
 *   node hosted/scripts/cf.ts site build
 * cf builds with the Wrangler installed in the Worker's own package, never one further up, and
 * hosted/ is no pnpm workspace package (Changesets would tag releases by name), so this links the
 * root's cf and wrangler into the Worker's node_modules first. `dev` also passes the secrets in
 * hosted/.dev.secrets, when that file exists.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

import { isWorker } from "./defines.ts";

const [worker = "", command = "", ...rest] = process.argv.slice(2);

if (!isWorker(worker)) {
  throw new Error(`Name a Worker, mcp or site, not "${worker}".`);
}

const root = new URL("../../node_modules/", import.meta.url);
const directory = new URL(`../${worker}/`, import.meta.url);
const modules = new URL("node_modules/", directory);

mkdirSync(modules, { recursive: true });

// Linked afresh each run, so a link to a version pnpm has since replaced never lingers.
for (const name of ["cf", "wrangler"]) {
  const link = new URL(name, modules);

  rmSync(link, { force: true, recursive: true });
  symlinkSync(realpathSync(new URL(name, root)), link, "dir");
}

const SECRETS_FILE = new URL("../.dev.secrets", import.meta.url);

/**
 * `KEY=value` lines of the git-ignored hosted/.dev.secrets (Dodo Payments' test keys), for `dev` only.
 * They go to Wrangler's dev server as `--var`: it reads process.env only when no .dev.vars exists,
 * and the Workers' is committed.
 */
const localSecrets = (): string[] => {
  if (command !== "dev" || !existsSync(SECRETS_FILE)) {
    return [];
  }

  return readFileSync(SECRETS_FILE, "utf-8")
    .split("\n")
    .flatMap((raw) => {
      const line = raw.trim();
      const at = line.indexOf("=");

      return line.startsWith("#") || at < 1
        ? []
        : ["--var", `${line.slice(0, at)}:${line.slice(at + 1)}`];
    });
};

// pnpm puts node_modules/.bin on the PATH of the scripts it runs.
const { status, error } = spawnSync(
  "cf",
  [command, ...rest, ...localSecrets()],
  {
    cwd: fileURLToPath(directory),
    // cf's own usage data stays off, as Wrangler's did (`send_metrics: false`).
    env: { ...process.env, CF_SEND_TELEMETRY: "false" },
    stdio: "inherit",
  }
);

if (error) {
  throw error;
}

process.exitCode = status ?? 1;
