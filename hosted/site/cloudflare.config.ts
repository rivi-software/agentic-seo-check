/**
 * The website (issue #39), a Worker of its own beside the MCP server's (../mcp/). Both deploy with
 * each change to main, the MCP server first (`pnpm run hosted:deploy-all`). Run it through
 * `pnpm run site:dev|site:build|site:deploy`, which run cf in this directory; its build settings
 * are in wrangler.config.ts. What both Workers share is in ../shared.config.ts.
 */
import { bindings, defineConfig, triggers } from "cf/config";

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

export default defineConfig({
  worker: {
    name: "agentic-seo-check-site",
    ...RUNTIME,
    entrypoint: "../src/site/worker.ts",
    // Its hostname, which it shares with the MCP server: that Worker's routes there take the
    // server's own paths (issue #168). It is also the one `site:dev` gives its requests. Then its
    // hostname before, which sends every request to agentic-seo.org (FORMER_SITE_HOST).
    domains: ["agentic-seo.org", "agentic-seo.rivi.software"],
    // Once a day: the waitlist's unconfirmed addresses whose link has run out are deleted
    // (worker.ts).
    triggers: [triggers.scheduled({ schedule: DAILY_CRON })],
    env: {
      // "open"; "no-crawls" audits a homepage alone; "closed" turns the form off. Change it and
      // deploy.
      MODE: bindings.text<string>("open"),
      ...SHARED_VARS,
      // The address the waitlist's emails come from, on a domain onboarded to Email Service; the
      // send-email binding allows it. Empty turns the waitlist's form off.
      WAITLIST_FROM: bindings.text("premium@rivi.software"),
      // The Dodo Payments product of the premium subscription (pdt_...), a monthly subscription
      // made in Dodo's dashboard, so the price changes without a deploy. Empty keeps Subscribe
      // off. A test mode product until launch; the live one replaces it with the live keys.
      DODO_PAYMENTS_PRODUCT: bindings.text(""),
      // "live_mode" charges cards; anything else is Dodo's test mode. Switch it with the live keys
      // and the live product, once the privacy policy and terms are live.
      DODO_PAYMENTS_ENVIRONMENT: bindings.text("test_mode"),
      // A deploy fails until these are set on the Worker (`pnpm run site:secret <NAME>`), rather
      // than put the website live with its form off, its requests unsigned, no Share button, or
      // account pages that cannot sign in or take payments (issue #229).
      TURNSTILE_SECRET_KEY: bindings.secret(),
      WEB_BOT_AUTH_KEYS: bindings.secret(),
      SHARE_KEY: bindings.secret(),
      DODO_PAYMENTS_API_KEY: bindings.secret(),
      DODO_PAYMENTS_WEBHOOK_KEY: bindings.secret(),
      ACCOUNT_SESSION_KEY: bindings.secret(),
      ...RATE_LIMITS,
      // Signups to the premium waitlist one IP address may send a minute (src/site/waitlist.ts,
      // issue #232): the website's alone.
      WAITLIST_SIGNUPS: bindings.rateLimit({
        namespace: "35007",
        simple: { limit: 5, period: 60 },
      }),
      ...SHARED_BINDINGS,
      // The premium waitlist (issue #232): the addresses, their answers and when each was
      // confirmed, in the EU. Its tables are in migrations/, which each deploy applies before it
      // deploys the website (`pnpm run site:migrate`).
      WAITLIST: bindings.d1({
        name: "agentic-seo-check-waitlist",
        id: "b43422ec-7419-40cd-ba78-9a78a09fde39",
      }),
      // Cloudflare Email Service, for the waitlist's emails (the link that confirms an address)
      // and the accounts' sign-in codes. Locally, Wrangler writes each email to a file instead.
      EMAIL: bindings.sendEmail({ allowedSenderAddresses: [ACCOUNTS_FROM] }),
      // The MCP server's Durable Object, so the form's requests count in the same day. It runs the
      // code the MCP server last deployed, which deploys first: keep its methods additive
      // (src/state.ts).
      STATE: bindings.durableObject({
        worker: SERVER_NAME,
        exportName: STATE_CLASS,
      }),
    },
  },
});
