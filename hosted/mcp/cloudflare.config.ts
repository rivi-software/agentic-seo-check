/**
 * The hosted MCP server (issue #35). Run it through `pnpm run
 * hosted:dev|hosted:build|hosted:deploy`, which run cf in this directory; its build settings are in
 * wrangler.config.ts. The website is a Worker of its own, ../site/, which shares this one's limits
 * and Durable Object (../shared.config.ts).
 */
import { bindings, defineConfig, exports, triggers } from "cf/config";

import {
  ACCOUNTS_FROM,
  DAILY_CRON,
  RATE_LIMITS,
  RUNTIME,
  SERVER_NAME,
  SHARED_BINDINGS,
  SHARED_VARS,
  STATE_CLASS,
} from "../shared.config.ts";

const HOST = "agentic-seo.org";

/** One of the server's own paths on agentic-seo.org. */
const path = (at: string) =>
  triggers.fetch({ pattern: `${HOST}${at}`, zone: HOST });

export default defineConfig({
  worker: {
    name: SERVER_NAME,
    ...RUNTIME,
    entrypoint: "../src/index.ts",
    // The same files the website serves on the one hostname. The server's pages load them from
    // there; its Worker serves them itself only under `hosted:dev`, where it answers every path
    // (src/index.ts). It runs first, so a former hostname still redirects them.
    assets: { runWorkerFirst: true },
    // The server's hostnames before, which keep answering at /mcp and send the rest to
    // agentic-seo.org (FORMER_SERVER_HOSTS), and serve the key directory that Signature-Agent names
    // (BOT_ORIGIN). Then the premium server (issue #229): the same tools behind an account's
    // sign-in, with OAuth's endpoints and discovery documents, which agentic-seo.org never serves
    // (src/premium/).
    domains: [
      "mcp.agentic-seo.rivi.software",
      "mcp.agentic-seo-check.rivi.software",
      "premium.agentic-seo.org",
    ],
    triggers: [
      // The server's own paths on agentic-seo.org (issue #168), whose custom domain is the
      // website's: Cloudflare runs a route before a custom domain on the same hostname. The first
      // route's hostname is also the one `hosted:dev` gives its requests.
      path("/mcp"),
      path("/crawler"),
      path("/.well-known/http-message-signatures-directory"),
      path("/.well-known/openai-apps-challenge"),
      // Fetches OpenAI's list of ChatGPT connector addresses once a day.
      triggers.scheduled({ schedule: DAILY_CRON }),
    ],
    env: {
      // "open"; "no-crawls" refuses crawls; "closed" refuses every tool call. Change it and deploy.
      // The website's form has a MODE of its own.
      MODE: bindings.text<string>("open"),
      ...SHARED_VARS,
      // Pages the premium server may render a day, all accounts together (issue #230).
      DAILY_RENDERS: bindings.json(2000),
      // The token OpenAI asks the domain to serve at /.well-known/openai-apps-challenge (#33); none
      // yet.
      OPENAI_APPS_CHALLENGE: bindings.text(""),
      // "on" lets a request with the header x-agentic-seo-premium: 1 reach the premium server on
      // any hostname, for `hosted:dev` and the tests, whose requests all carry the first route's
      // hostname. .dev.vars turns it on; production keeps it off.
      PREMIUM_DEV: bindings.text<string>("off"),
      // A deploy fails until these are set on the Worker (`pnpm run hosted:secret <NAME>`), rather
      // than put the premium server live with a sign-in that no person can pass, or the requests
      // unsigned. CRUX_API_KEY and PSI_API_KEY (issue #222) stay optional.
      TURNSTILE_SECRET_KEY: bindings.secret(),
      WEB_BOT_AUTH_KEYS: bindings.secret(),
      ...RATE_LIMITS,
      ...SHARED_BINDINGS,
      // The OAuth grants and tokens of the premium server (src/premium/provider.ts), kept by
      // @cloudflare/workers-oauth-provider as hashes, with each grant's props encrypted. In the EU
      // jurisdiction.
      OAUTH_KV: bindings.kv({ id: "38e1d186ebd643659564aee9f6e5fc01" }),
      // Cloudflare Email Service, for the premium server's sign-in codes. Locally, Wrangler keeps
      // each email instead of sending it.
      EMAIL: bindings.sendEmail({
        allowedSenderAddresses: [ACCOUNTS_FROM],
      }),
      // The day's count of outgoing requests, the sites each caller audited today, and ChatGPT's
      // connector addresses. The website binds it too.
      STATE: bindings.durableObject({
        worker: SERVER_NAME,
        exportName: STATE_CLASS,
      }),
      // The Workflow that runs a background crawl seo_start_crawl started (src/crawls.ts, issue
      // #209). The website starts none, so it binds none.
      CRAWLS: bindings.workflow({
        name: "agentic-seo-check-crawls",
        worker: SERVER_NAME,
        exportName: "CrawlWorkflow",
      }),
      // Browser Run (issue #230), for a subscriber's `render` on the premium server
      // (src/browser.ts). It fetches nothing itself: every request it makes is answered by the
      // audit's own gated, signed fetch.
      BROWSER: bindings.browser({}),
      ASSETS: bindings.assets(),
    },
    // The classes this Worker exports. HostedState has kept its data in SQLite since its first
    // deploy (Wrangler's migration v1, new_sqlite_classes).
    exports: {
      [STATE_CLASS]: exports.durableObject({ storage: "sqlite" }),
      CrawlWorkflow: exports.workflow({ name: "agentic-seo-check-crawls" }),
    },
  },
});
