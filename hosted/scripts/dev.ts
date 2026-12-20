/**
 * Runs both Workers locally with `alchemy dev` (alchemy.run.ts), in a stage of the developer's own,
 * with local databases, bucket and namespace: the MCP server and the website, which binds its
 * Durable Object. The variables and secrets come from .dev.vars (Cloudflare's Turnstile test keys,
 * the RFC 9421 test key, the analytics off), and from the git-ignored .dev.secrets when it exists
 * (Dodo Payments' test keys, `KEY=value` lines), which this passes as the environment.
 *   pnpm run hosted:dev
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const hosted = fileURLToPath(new URL("../", import.meta.url));
const SECRETS_FILE = new URL("../.dev.secrets", import.meta.url);

/** The `KEY=value` lines of .dev.secrets, read as Node reads a .env file: quotes, `export` and all. */
const localSecrets = (): NodeJS.Dict<string> =>
  existsSync(SECRETS_FILE) ? parseEnv(readFileSync(SECRETS_FILE, "utf-8")) : {};

// pnpm puts node_modules/.bin on the PATH of the scripts it runs.
const { status, error } = spawnSync(
  "alchemy",
  ["dev", "--env-file", ".dev.vars", ...process.argv.slice(2)],
  { cwd: hosted, stdio: "inherit", env: { ...process.env, ...localSecrets() } }
);

if (error) {
  throw error;
}

process.exitCode = status ?? 1;
