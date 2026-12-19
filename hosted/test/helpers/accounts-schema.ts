import { readdirSync, readFileSync } from "node:fs";

const DIRECTORY = new URL("../../migrations-accounts/", import.meta.url);

/** Each migration of the accounts database, in the order a deploy applies them. */
export const ACCOUNTS_MIGRATIONS: readonly string[] = readdirSync(DIRECTORY)
  .filter((name) => name.endsWith(".sql"))
  .toSorted()
  .map((name) => readFileSync(new URL(name, DIRECTORY), "utf-8"));

/** The accounts database as a deploy leaves it: every migration, one after another. */
export const ACCOUNTS_SCHEMA = ACCOUNTS_MIGRATIONS.join("\n");
