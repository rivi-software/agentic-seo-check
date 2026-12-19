/**
 * What the MCP server's Worker (mcp/cloudflare.config.ts) and the website's
 * (site/cloudflare.config.ts) share: they deploy apart, but count in the same limits, write the
 * same dataset and bucket, and read the same accounts. Both configurations take these from here, so
 * they cannot drift; hosted/test/configs.test.ts holds the rest.
 */
import { bindings } from "cf/config";

/** The runtime, the CPU limit and the logs of both Workers. */
export const RUNTIME = {
  // Node.js compatibility is on by default from 2026-08-04.
  compatibilityDate: "2026-11-01",
  // fetch() to a site on Cloudflare goes through its zone's front door (redirects, WAF, Workers),
  // as a search engine's request does, rather than straight to its origin.
  compatibilityFlags: ["global_fetch_strictly_public"],
  workersDev: false,
  previewUrls: false,
  // A crawl at the caps (100 pages, both audits) took 6 s of CPU on a laptop with 113 KB pages
  // (issue #73); Cloudflare's machines are slower and pages may be larger. Workers Paid allows
  // 300 s. A crawl from the website's form costs the same.
  limits: { cpuMs: 120_000 },
  // Smart Placement runs the fetch handler where its requests finish fastest rather than beside the
  // caller: the Durable Object, D1 databases and R2 bucket are all in the EU. It moves no RPC,
  // cron, Workflow or static asset. A rate limit, counted per location, counts where the Worker
  // runs.
  placement: { mode: "smart" as const },
  // Errors only, as the Worker logs them: no invocation logs, which carry request details.
  // Traces stay off (issue #208): the span of every outgoing fetch keeps url.full, url.path and
  // server.address, so a trace would hold the audited page's address and hostname, and no setting
  // drops them (redactQueryString takes out the query only). Off is stated, not left out,
  // because Cloudflare plans to turn traces on wherever observability is enabled.
  observability: {
    enabled: true,
    redactQueryString: true,
    logs: { invocationLogs: false },
    traces: { enabled: false },
  },
};

/** A rate limit: `limit` requests a `period` of seconds, in `namespace`. */
const rateLimit = (namespace: string, limit: number) =>
  bindings.rateLimit({ namespace, simple: { limit, period: 60 } });

/**
 * The rate limits of the MCP server, which the website has too: a run of its form counts as a call
 * of its IP address, and its requests to a site count with the MCP server's. Approximate, and
 * counted per Cloudflare location. The landing page and the refusals state these numbers
 * (scripts/defines.ts).
 */
export const RATE_LIMITS = {
  // Requests to one hostname, from every caller together: a crawl at the caps sends about 300.
  SITE_REQUESTS: rateLimit("35001", 600),
  // Tool calls per IP address (seo_list_rules is not counted), and the crawls among them.
  CALLER_CALLS: rateLimit("35002", 30),
  CALLER_CRAWLS: rateLimit("35003", 3),
  // claude.ai and ChatGPT call from their platforms' own addresses: one caller each, with ten
  // times the limits.
  PLATFORM_CALLS: rateLimit("35004", 300),
  PLATFORM_CRAWLS: rateLimit("35005", 30),
  // Reports one IP address may share a minute, uploaded to the website or kept by the MCP server's
  // seo_share_report (src/shared-reports.ts).
  SHARE_UPLOADS: rateLimit("35006", 5),
  // Sign-in codes one IP address may ask for a minute (src/accounts/codes.ts, issue #229), on the
  // premium server's sign-in and the website's account pages together.
  SIGN_IN_CODES: rateLimit("35008", 5),
  // Pages one premium account may render a minute (issue #230), in the MCP server's browser. The
  // website shares it with the other limits though it renders nothing.
  RENDER_CALLS: rateLimit("35009", 10),
  // Calls with `lighthouse` one premium account may make a minute (issue #222), each a PageSpeed
  // Insights run from RIVI's key. The website shares it though it runs no lab.
  LAB_CALLS: rateLimit("35010", 5),
};

/** The premium accounts' sender, which the send-email binding allows. */
export const ACCOUNTS_FROM = "premium@rivi.software";

/** The variables both Workers read the same. */
export const SHARED_VARS = {
  // Outgoing requests a day, all callers together: past it, audits that request sites wait for
  // 00:00 UTC. The website's form checks the same count.
  DAILY_REQUESTS: bindings.json(100_000),
  // The same for paid calls on the premium server (issue #230), counted apart from DAILY_REQUESTS.
  PAID_DAILY_REQUESTS: bindings.json(100_000),
  // Different sites (hostnames, without www.) one caller may audit a day (issue #73): an IP
  // address, or claude.ai and ChatGPT, each for all its users together. A site audited today
  // stays open to its caller until 00:00 UTC.
  CALLER_SITES: bindings.json(10),
  PLATFORM_SITES: bindings.json(100),
  // Where the Durable Object runs and keeps its data (src/state.ts, issue #78): the codes of the
  // daily cap on sites stay in the EU. .dev.vars sets "none" for local runs, since workerd has no
  // jurisdictions. Both Workers name the same, so that they share one object.
  STATE_JURISDICTION: bindings.text("eu"),
  // Usage analytics in PostHog's EU project "Agentic SEO" (issue #57): the pages' pageviews and
  // events, after their consent banner's rules, and one event per MCP tool call. It is the managed
  // proxy POSTHOG_HOST names in src/telemetry/posthog.ts, which the website's CSP allows. Empty
  // turns them off; .dev.vars empties it for local runs.
  POSTHOG_HOST: bindings.text("https://g.rivi.software"),
  // The address the sign-in codes come from, which the send-email binding allows. Empty turns
  // signing in off.
  ACCOUNTS_FROM: bindings.text(ACCOUNTS_FROM),
  // The public site key of the Turnstile widget ("agentic-seo-check website audit form",
  // invisible), on the website's form and the premium server's sign-in. Its secret key is the
  // Worker secret TURNSTILE_SECRET_KEY. .dev.vars has Cloudflare's test keys for local runs.
  TURNSTILE_SITE_KEY: bindings.text("0x4AAAAAAF7cZ5A-51MpK6BR"),
};

/** The resources both Workers bind. */
export const SHARED_BINDINGS = {
  // One record per tool call or run of the form: the tool, the outcome, the duration, the requests
  // and pages, the target hostname. Analytics Engine keeps data for three months.
  CALLS: bindings.analyticsEngineDataset({ name: "agentic_seo_check_calls" }),
  // Shared reports (src/shared-reports.ts): each kept for 30 days in the EU, under a random id. The
  // bucket's lifecycle rules delete them (hosted/README.md). Background crawls (src/crawls.ts,
  // issue #209) are kept beside them for 7 days (CRAWL_DAYS), under crawls/, with a rule of their
  // own.
  SHARED_REPORTS: bindings.r2({
    name: "agentic-seo-check-shared-reports",
    jurisdiction: "eu",
  }),
  // The premium accounts (issue #229): an address, its Dodo Payments customer and subscription, and
  // pending sign-in codes, in the EU jurisdiction. Its tables are in migrations-accounts/, which
  // each deploy applies before it deploys the website (`pnpm run site:migrate-accounts`).
  ACCOUNTS: bindings.d1({
    name: "agentic-seo-check-accounts",
    id: "9136b689-56af-4781-aeb0-0a2be3381955",
  }),
};

/** The Durable Object's class, which the MCP server's Worker exports and both bind. */
export const STATE_CLASS = "HostedState";

/** The MCP server's Worker, which the website binds the Durable Object of. */
export const SERVER_NAME = "agentic-seo-check-mcp";

/** The daily cron trigger of both Workers. */
export const DAILY_CRON = "17 3 * * *";
