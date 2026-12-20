/**
 * The two Workers as plain data: the MCP server's (`agentic-seo-check-mcp`, src/index.ts) and the
 * website's (`agentic-seo-check-site`, the Next.js app in site/). They deploy apart, but count in
 * the same limits, write the same dataset and bucket, and read the same accounts, so what they share
 * is written once here. alchemy.run.ts deploys them from it, scripts/defines.ts builds the rate
 * limits into the code, scripts/wrangler-config.ts runs them in workerd with the same bindings, and
 * test/configs.test.ts holds the rest. Nothing here imports Alchemy, so Node and the tests read it
 * as it is.
 */

/** The MCP server's Worker, which the website binds the Durable Object of. */
export const SERVER_NAME = "agentic-seo-check-mcp";

/** The website's Worker. */
export const SITE_NAME = "agentic-seo-check-site";

/** The Durable Object's class, which the MCP server's Worker exports and both bind. */
export const STATE_CLASS = "HostedState";

/** The Workflow of background crawls (src/crawls.ts, issue #209), which only the MCP server binds. */
export const CRAWLS_WORKFLOW = {
  name: "agentic-seo-check-crawls",
  className: "CrawlWorkflow",
};

/** The hostname both Workers answer on (issue #168). */
export const HOST = "agentic-seo.org";

/** The daily cron trigger of the MCP server, which runs the website's daily task too (src/index.ts). */
export const DAILY_CRON = "17 3 * * *";

/** The premium accounts' sender, which the send-email binding allows. */
export const ACCOUNTS_FROM = "premium@rivi.software";

/** The runtime, the CPU limit and the logs of both Workers. */
export const RUNTIME = {
  // Node.js compatibility is on by default from 2026-08-04.
  compatibilityDate: "2026-11-01",
  // fetch() to a site on Cloudflare goes through its zone's front door (redirects, WAF, Workers),
  // as a search engine's request does, rather than straight to its origin. The module registry
  // stays the one Wrangler gave the Workers before Alchemy deployed them.
  compatibilityFlags: [
    "global_fetch_strictly_public",
    "legacy_module_registry",
  ],
  // A crawl at the caps (100 pages, both audits) took 6 s of CPU on a laptop with 113 KB pages
  // (issue #73); Cloudflare's machines are slower and pages may be larger. Workers Paid allows
  // 300 s. A crawl from the website's form costs the same.
  cpuMs: 120_000,
};

/** A rate limit: `limit` requests a minute, in the namespace `namespaceId`. */
export interface RateLimitSpec {
  namespaceId: string;
  limit: number;
}

/** Every rate limit is counted a minute. */
export const RATE_LIMIT_PERIOD = 60;

/**
 * The rate limits of the MCP server, which the website has too: a run of its form counts as a call
 * of its IP address, and its requests to a site count with the MCP server's. Approximate, and
 * counted per Cloudflare location. The landing page and the refusals state these numbers
 * (scripts/defines.ts).
 */
export const RATE_LIMITS = {
  // Requests to one hostname, from every caller together: a crawl at the caps sends about 300.
  SITE_REQUESTS: { namespaceId: "35001", limit: 600 },
  // Tool calls per IP address (seo_list_rules is not counted), and the crawls among them.
  CALLER_CALLS: { namespaceId: "35002", limit: 30 },
  CALLER_CRAWLS: { namespaceId: "35003", limit: 3 },
  // claude.ai and ChatGPT call from their platforms' own addresses: one caller each, with ten
  // times the limits.
  PLATFORM_CALLS: { namespaceId: "35004", limit: 300 },
  PLATFORM_CRAWLS: { namespaceId: "35005", limit: 30 },
  // Reports one IP address may share a minute, uploaded to the website or kept by the MCP server's
  // seo_share_report (src/shared-reports.ts).
  SHARE_UPLOADS: { namespaceId: "35006", limit: 5 },
  // Sign-in codes one IP address may ask for a minute (src/accounts/codes.ts, issue #229), on the
  // premium server's sign-in and the website's account pages together.
  SIGN_IN_CODES: { namespaceId: "35008", limit: 5 },
  // Pages one premium account may render a minute (issue #230), in the MCP server's browser. The
  // website shares it with the other limits though it renders nothing.
  RENDER_CALLS: { namespaceId: "35009", limit: 10 },
  // Calls with `lighthouse` one premium account may make a minute (issue #222), each a PageSpeed
  // Insights run from RIVI's key. The website shares it though it runs no lab.
  LAB_CALLS: { namespaceId: "35010", limit: 5 },
} satisfies Record<string, RateLimitSpec>;

/** The website's own rate limits, beside the server's. */
export const SITE_RATE_LIMITS = {
  // Signups to the premium waitlist one IP address may send a minute (src/site/waitlist.ts, issue
  // #232).
  WAITLIST_SIGNUPS: { namespaceId: "35007", limit: 5 },
} satisfies Record<string, RateLimitSpec>;

/** A Worker's rate limits by binding name: requests allowed a period, in seconds. */
export type RateLimits = Record<string, { limit: number; period: number }>;

const withPeriod = (limits: Record<string, RateLimitSpec>): RateLimits =>
  Object.fromEntries(
    Object.entries(limits).map(([name, { limit }]) => [
      name,
      { limit, period: RATE_LIMIT_PERIOD },
    ])
  );

/** Each Worker's rate limits, as its code reads them (src/limits.ts). */
export const rateLimitsOf = (worker: "mcp" | "site"): RateLimits =>
  worker === "mcp"
    ? withPeriod(RATE_LIMITS)
    : withPeriod({ ...RATE_LIMITS, ...SITE_RATE_LIMITS });

/** The variables both Workers read the same, in production. */
export const SHARED_VARS = {
  // Outgoing requests a day, all callers together: past it, audits that request sites wait for
  // 00:00 UTC. The website's form checks the same count.
  DAILY_REQUESTS: 100_000,
  // The same for paid calls on the premium server (issue #230), counted apart from DAILY_REQUESTS.
  PAID_DAILY_REQUESTS: 100_000,
  // Different sites (hostnames, without www.) one caller may audit a day (issue #73): an IP
  // address, or claude.ai and ChatGPT, each for all its users together. A site audited today
  // stays open to its caller until 00:00 UTC.
  CALLER_SITES: 10,
  PLATFORM_SITES: 100,
  // Where the Durable Object runs and keeps its data (src/state.ts, issue #78): the codes of the
  // daily cap on sites stay in the EU. .dev.vars sets "none" for local runs, since workerd has no
  // jurisdictions. Both Workers name the same, so that they share one object.
  STATE_JURISDICTION: "eu",
  // Usage analytics in PostHog's EU project "Agentic SEO" (issue #57): the pages' pageviews and
  // events, after their consent banner's rules, and one event per MCP tool call. It is the managed
  // proxy POSTHOG_HOST names in src/telemetry/posthog.ts, which the website's CSP allows. Empty
  // turns them off; .dev.vars empties it for local runs.
  POSTHOG_HOST: "https://g.rivi.software",
  // The address the sign-in codes come from, which the send-email binding allows. Empty turns
  // signing in off.
  ACCOUNTS_FROM,
  // The public site key of the Turnstile widget ("agentic-seo-check website audit form",
  // invisible), on the website's form and the premium server's sign-in. Its secret key is the
  // Worker secret TURNSTILE_SECRET_KEY. .dev.vars has Cloudflare's test keys for local runs.
  TURNSTILE_SITE_KEY: "0x4AAAAAAF7cZ5A-51MpK6BR",
};

/** The MCP server's own variables. */
export const SERVER_VARS = {
  // "open"; "no-crawls" refuses crawls; "closed" refuses every tool call. Change it and deploy.
  // The website's form has a MODE of its own.
  MODE: "open",
  ...SHARED_VARS,
  // Pages the premium server may render a day, all accounts together (issue #230).
  DAILY_RENDERS: 2000,
  // The token OpenAI asks the domain to serve at /.well-known/openai-apps-challenge (#33); none
  // yet.
  OPENAI_APPS_CHALLENGE: "",
  // "on" lets a request with the header x-agentic-seo-premium: 1 reach the premium server on any
  // hostname, for local runs and the tests, whose requests all carry one hostname. .dev.vars turns
  // it on; production keeps it off.
  PREMIUM_DEV: "off",
};

/** The website's own variables. */
export const SITE_VARS = {
  // "open"; "no-crawls" audits a homepage alone; "closed" turns the form off. Change it and deploy.
  MODE: "open",
  ...SHARED_VARS,
  // The address the waitlist's emails come from, on a domain onboarded to Email Service; the
  // send-email binding allows it. Empty turns the waitlist's form off.
  WAITLIST_FROM: ACCOUNTS_FROM,
  // The Dodo Payments product of the premium subscription (pdt_...), a monthly subscription made in
  // Dodo's dashboard, so the price changes without a deploy. Empty keeps Subscribe off. A test mode
  // product until launch; the live one replaces it with the live keys.
  DODO_PAYMENTS_PRODUCT: "",
  // "live_mode" charges cards; anything else is Dodo's test mode. Switch it with the live keys and
  // the live product, once the privacy policy and terms are live.
  DODO_PAYMENTS_ENVIRONMENT: "test_mode",
};

/**
 * The variables a local run or a test replaces, from hosted/.dev.vars: the analytics off, the
 * Durable Object without a jurisdiction, the premium server on any hostname, Turnstile's test key.
 */
export const LOCAL_VARS = [
  "POSTHOG_HOST",
  "STATE_JURISDICTION",
  "PREMIUM_DEV",
  "TURNSTILE_SITE_KEY",
] as const;

/**
 * The secrets each Worker reads. Production's are set on each Worker apart (`pnpm run
 * hosted:secret` and `site:secret`, hosted/README.md), so no CI job holds them, and a deploy keeps
 * them; a local run reads them from .dev.vars and .dev.secrets. The optional ones (CRUX_API_KEY,
 * PSI_API_KEY, SHARE_KEY_PREVIOUS) are set the same way.
 */
export const SERVER_SECRETS = [
  "TURNSTILE_SECRET_KEY",
  "WEB_BOT_AUTH_KEYS",
] as const;

export const SITE_SECRETS = [
  "TURNSTILE_SECRET_KEY",
  "WEB_BOT_AUTH_KEYS",
  "SHARE_KEY",
  "DODO_PAYMENTS_API_KEY",
  "DODO_PAYMENTS_WEBHOOK_KEY",
  "ACCOUNT_SESSION_KEY",
] as const;

/** The resources that hold data, as they exist in production. Each is in the EU. */
export const RESOURCES = {
  // One record per tool call or run of the form: the tool, the outcome, the duration, the requests
  // and pages, the target hostname. Analytics Engine keeps data for three months.
  CALLS: { dataset: "agentic_seo_check_calls" },
  // Shared reports (src/shared-reports.ts): each kept for 30 days, under a random id, and background
  // crawls (src/crawls.ts, issue #209) beside them for 7 days, under crawls/. The bucket's lifecycle
  // rules delete them (hosted/README.md); a deploy binds the bucket and never changes it.
  SHARED_REPORTS: {
    name: "agentic-seo-check-shared-reports",
    jurisdiction: "eu",
  },
  // The premium accounts (issue #229): an address, its Dodo Payments customer and subscription, and
  // pending sign-in codes. A deploy applies the migrations in migrations-accounts/ first.
  ACCOUNTS: {
    name: "agentic-seo-check-accounts",
    id: "9136b689-56af-4781-aeb0-0a2be3381955",
    jurisdiction: "eu",
    migrations: "migrations-accounts",
  },
  // The premium waitlist (issue #232): the addresses, their answers and when each was confirmed. A
  // deploy applies the migrations in migrations/ first.
  WAITLIST: {
    name: "agentic-seo-check-waitlist",
    id: "b43422ec-7419-40cd-ba78-9a78a09fde39",
    jurisdiction: "eu",
    migrations: "migrations",
  },
  // The OAuth grants and tokens of the premium server (src/premium/provider.ts), kept by
  // @cloudflare/workers-oauth-provider as hashes, with each grant's props encrypted.
  OAUTH_KV: { id: "38e1d186ebd643659564aee9f6e5fc01" },
} as const;

/**
 * The MCP server's custom domains: the premium server (issue #229), with OAuth's endpoints and
 * discovery documents, which agentic-seo.org never serves (src/premium/), and the server's
 * hostnames before, which keep answering at /mcp and send the rest to agentic-seo.org
 * (FORMER_SERVER_HOSTS), and serve the key directory that Signature-Agent names (BOT_ORIGIN).
 */
export const SERVER_DOMAINS = [
  "premium.agentic-seo.org",
  "mcp.agentic-seo.rivi.software",
  "mcp.agentic-seo-check.rivi.software",
];

/**
 * The server's own paths on agentic-seo.org (issue #168), whose custom domain is the website's:
 * Cloudflare runs a route before a custom domain on the same hostname.
 */
export const SERVER_ROUTE_PATHS = [
  "/mcp",
  "/crawler",
  "/.well-known/http-message-signatures-directory",
  "/.well-known/openai-apps-challenge",
];

/**
 * The website's custom domains: its hostname, which it shares with the MCP server, and its
 * hostname before, which sends every request to agentic-seo.org (FORMER_SITE_HOST).
 */
export const SITE_DOMAINS = [HOST, "agentic-seo.rivi.software"];
