/**
 * The MCP server's Worker and the website's deploy apart but share their limits, so what one states
 * of them the other must state the same. Both are plain data in workers.config.ts, which
 * alchemy.run.ts deploys and the workerd tests start (scripts/wrangler-config.ts).
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { POSTHOG_HOST } from "../../src/telemetry/posthog.ts";
import {
  FORMER_SERVER_HOSTS,
  FORMER_SITE_HOST,
  ORIGIN,
  PREMIUM_HOST,
  SERVER_PATHS,
} from "../src/limits.ts";
import {
  CRAWLS_WORKFLOW,
  HOST,
  LOCAL_VARS,
  RATE_LIMITS,
  rateLimitsOf,
  RESOURCES,
  RUNTIME,
  SERVER_DOMAINS,
  SERVER_ROUTE_PATHS,
  SERVER_SECRETS,
  SERVER_VARS,
  SHARED_VARS,
  SITE_DOMAINS,
  SITE_RATE_LIMITS,
  SITE_SECRETS,
  SITE_VARS,
} from "../workers.config.ts";

/** A package.json's fields the test reads. */
interface Manifest {
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

const manifest = (path: string): Manifest =>
  // SAFETY: the package.json files of the repository and of installed packages, which are JSON.
  JSON.parse(
    readFileSync(new URL(`../../${path}`, import.meta.url), "utf-8")
  ) as Manifest;

describe("the two Workers' configurations", () => {
  it("give the website the MCP server's shared variables, as the server has them", () => {
    for (const [name, value] of Object.entries(SHARED_VARS)) {
      expect(SITE_VARS).toHaveProperty(name, value);
      expect(SERVER_VARS).toHaveProperty(name, value);
    }
  });

  it("give the website each of the MCP server's rate limits as the server has it, and the website's own beside them", () => {
    expect(rateLimitsOf("site")).toStrictEqual({
      ...rateLimitsOf("mcp"),
      // The premium waitlist's, the website's alone (issue #232).
      WAITLIST_SIGNUPS: { limit: 5, period: 60 },
    });
    expect(SITE_RATE_LIMITS.WAITLIST_SIGNUPS.namespaceId).toBe("35007");
    // Sign-in codes for the premium accounts (issue #229), on both Workers' forms together.
    expect(rateLimitsOf("mcp")).toMatchObject({
      SIGN_IN_CODES: { limit: 5, period: 60 },
    });
    expect(RATE_LIMITS.SIGN_IN_CODES.namespaceId).toBe("35008");
    expect(rateLimitsOf("mcp")).not.toHaveProperty("WAITLIST_SIGNUPS");
  });

  it("give each rate limit a namespace of its own", () => {
    const namespaces = Object.values({
      ...RATE_LIMITS,
      ...SITE_RATE_LIMITS,
    }).map((limit) => limit.namespaceId);

    expect(new Set(namespaces).size).toBe(namespaces.length);
  });

  it("send the analytics to the host the website's CSP allows", () => {
    expect(SHARED_VARS.POSTHOG_HOST).toBe(POSTHOG_HOST);
  });

  it("keep the Durable Object and every store of data in the EU (issue #78)", () => {
    expect(SHARED_VARS.STATE_JURISDICTION).toBe("eu");
    expect(RESOURCES.SHARED_REPORTS.jurisdiction).toBe("eu");
    expect(RESOURCES.ACCOUNTS.jurisdiction).toBe("eu");
    expect(RESOURCES.WAITLIST.jurisdiction).toBe("eu");
  });

  it("route the hostname to the website, and the MCP server's own paths on it to the server (issue #168)", () => {
    expect(HOST).toBe(new URL(ORIGIN).hostname);
    expect(SITE_DOMAINS).toStrictEqual([HOST, FORMER_SITE_HOST]);
    expect(SERVER_ROUTE_PATHS).toStrictEqual(SERVER_PATHS);
    expect(new Set(SERVER_DOMAINS)).toStrictEqual(
      new Set([...FORMER_SERVER_HOSTS, PREMIUM_HOST])
    );
  });

  it("give the premium server the website's sender and site key, and its secrets (issue #229)", () => {
    expect(SERVER_VARS.ACCOUNTS_FROM).toBe(SITE_VARS.ACCOUNTS_FROM);
    expect(SERVER_VARS.TURNSTILE_SITE_KEY).toBe(SITE_VARS.TURNSTILE_SITE_KEY);

    for (const secret of SERVER_SECRETS) {
      expect(SITE_SECRETS).toContain(secret);
    }
  });

  it("keep the premium server's way in on any hostname off in production", () => {
    expect(SERVER_VARS.PREMIUM_DEV).toBe("off");
  });

  it("let a local run replace only the variables .dev.vars sets", () => {
    const local = readFileSync(
      new URL("../.dev.vars", import.meta.url),
      "utf-8"
    );

    for (const name of LOCAL_VARS) {
      expect(local).toMatch(new RegExp(`^${name}=`, "mu"));
    }
  });

  it("give both the premium server's renders and lab runs a minute, and the subscribers' requests a day (issues #222, #230)", () => {
    expect(rateLimitsOf("mcp")).toMatchObject({
      RENDER_CALLS: { limit: 10, period: 60 },
      LAB_CALLS: { limit: 5, period: 60 },
    });
    expect(SERVER_VARS.PAID_DAILY_REQUESTS).toBe(100_000);
    expect(SERVER_VARS.DAILY_RENDERS).toBe(2000);
  });

  it("name the background crawls' Workflow as it was first deployed (issue #209)", () => {
    expect(CRAWLS_WORKFLOW).toStrictEqual({
      name: "agentic-seo-check-crawls",
      className: "CrawlWorkflow",
    });
  });

  it("keep the module registry Wrangler deployed with", () => {
    expect(RUNTIME.compatibilityFlags).toContain("legacy_module_registry");
  });

  it("build the website with the OpenNext that Alchemy's Next.js build expects", () => {
    const root = manifest("package.json").devDependencies ?? {};

    const frameworks = manifest(
      "node_modules/@alchemy.run/frontend-frameworks/package.json"
    ).peerDependencies;

    expect(root["@opennextjs/cloudflare"]).toBe(
      frameworks?.["@opennextjs/cloudflare"]
    );
  });
});
