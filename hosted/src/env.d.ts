/**
 * The MCP server's bindings, `Env`, as alchemy.run.ts binds them from workers.config.ts: the
 * variables with their production types, the secrets a deploy requires, the rate limits, and the
 * resources. The runtime's own types come from @cloudflare/workers-types (tsconfig.json). The
 * website's code names the bindings it reads itself (src/site/audit.ts's SiteEnv).
 * src/site/modules.d.ts declares the modules the website's build imports as data.
 */
import type { BrowserWorker } from "@cloudflare/playwright";

import type {
  RATE_LIMITS,
  SERVER_SECRETS,
  SERVER_VARS,
} from "../workers.config.ts";
import type { CrawlParams } from "./crawls.ts";
import type { HostedState } from "./state.ts";

/** A variable's type as the Worker reads it: a string stays a string, a number a number. */
type Variables<Vars> = {
  [Name in keyof Vars]: Vars[Name] extends string ? string : Vars[Name];
};

declare global {
  interface Env
    extends
      Variables<typeof SERVER_VARS>,
      Record<(typeof SERVER_SECRETS)[number], string>,
      Record<keyof typeof RATE_LIMITS, RateLimit> {
    CALLS: AnalyticsEngineDataset;
    SHARED_REPORTS: R2Bucket;
    ACCOUNTS: D1Database;
    WAITLIST: D1Database;
    OAUTH_KV: KVNamespace;
    EMAIL: SendEmail;
    STATE: DurableObjectNamespace<HostedState>;
    CRAWLS: Workflow<CrawlParams>;
    BROWSER: BrowserWorker;
    ASSETS: Fetcher;
  }
}
