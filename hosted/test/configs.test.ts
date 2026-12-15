/**
 * The MCP server's Worker (mcp/cloudflare.config.ts) and the website's (site/cloudflare.config.ts)
 * deploy apart but share their limits (shared.config.ts), so what one configuration states of them
 * the other must state the same.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { POSTHOG_HOST } from "../../src/telemetry/posthog.ts";
import { readConfig, readRateLimits, WORKERS } from "../scripts/defines.ts";
import {
  FORMER_SERVER_HOSTS,
  FORMER_SITE_HOST,
  ORIGIN,
  PREMIUM_HOST,
  SERVER_PATHS,
} from "../src/limits.ts";

const server = readConfig("mcp");
const site = readConfig("site");

/** A Worker's settings both must have the same. */
const settings = (config: typeof server | typeof site) => ({
  compatibilityDate: config.compatibilityDate,
  compatibilityFlags: config.compatibilityFlags,
  limits: config.limits,
  placement: config.placement,
  observability: config.observability,
  CALLS: config.env.CALLS,
  SHARED_REPORTS: config.env.SHARED_REPORTS,
  DAILY_REQUESTS: config.env.DAILY_REQUESTS,
  PAID_DAILY_REQUESTS: config.env.PAID_DAILY_REQUESTS,
  CALLER_SITES: config.env.CALLER_SITES,
  PLATFORM_SITES: config.env.PLATFORM_SITES,
  POSTHOG_HOST: config.env.POSTHOG_HOST,
  STATE_JURISDICTION: config.env.STATE_JURISDICTION,
});

/** A package.json's development dependencies. */
const devDependencies = (path: URL): Record<string, string> =>
  // SAFETY: both package.json files the test reads list devDependencies, which it compares.
  (
    JSON.parse(readFileSync(path, "utf-8")) as {
      devDependencies: Record<string, string>;
    }
  ).devDependencies;

describe("the two Workers' configurations", () => {
  it("give the website the MCP server's runtime, limits, namespaces and dataset", () => {
    expect(settings(site)).toStrictEqual(settings(server));
    // Smart Placement: each fetch handler runs near the EU state it calls, not beside the caller.
    expect(server.placement).toStrictEqual({ mode: "smart" });
  });

  it("give the website each of the MCP server's rate limits as the server has it, and the website's own beside them", () => {
    expect(readRateLimits("site")).toStrictEqual({
      ...readRateLimits("mcp"),
      // The premium waitlist's, the website's alone (issue #232).
      WAITLIST_SIGNUPS: { limit: 5, period: 60 },
    });
    expect(site.env.WAITLIST_SIGNUPS.namespace).toBe("35007");
    // Sign-in codes for the premium accounts (issue #229), on both Workers' forms together.
    expect(readRateLimits("mcp")).toMatchObject({
      SIGN_IN_CODES: { limit: 5, period: 60 },
    });
    expect(server.env.SIGN_IN_CODES.namespace).toBe("35008");
    expect(readRateLimits("mcp")).not.toHaveProperty("WAITLIST_SIGNUPS");
  });

  it("bind the website to the MCP server's Durable Object, which the server exports in SQLite", () => {
    expect(site.env.STATE).toStrictEqual(server.env.STATE);
    expect(server.env.STATE.worker).toBe(server.name);
    expect(server.exports.HostedState).toStrictEqual({
      type: "durable-object",
      storage: "sqlite",
    });
  });

  it("keep traces off, since a fetch span holds the audited page's address (issue #208)", () => {
    expect(server.observability.traces).toStrictEqual({ enabled: false });
  });

  it("send the analytics to the host the website's CSP allows", () => {
    expect(server.env.POSTHOG_HOST.value).toBe(POSTHOG_HOST);
    expect(site.env.POSTHOG_HOST.value).toBe(POSTHOG_HOST);
  });

  it("keep the Durable Object in the EU (issue #78)", () => {
    expect(server.env.STATE_JURISDICTION.value).toBe("eu");
  });

  it("route the hostname to the website, and the MCP server's own paths on it to the server (issue #168)", () => {
    const host = new URL(ORIGIN).hostname;

    expect(site.domains).toStrictEqual([host, FORMER_SITE_HOST]);

    expect(
      server.triggers.filter((trigger) => trigger.type === "fetch")
    ).toStrictEqual(
      SERVER_PATHS.map((path) => ({
        type: "fetch",
        pattern: `${host}${path}`,
        zone: host,
      }))
    );
    expect(server.domains).toStrictEqual([
      ...FORMER_SERVER_HOSTS,
      PREMIUM_HOST,
    ]);
  });

  it("serve the website's fixed files first, and the MCP server's only behind its own routes (issue #202)", () => {
    expect(server.assets).toStrictEqual({ runWorkerFirst: true });
    expect(server.env.ASSETS).toStrictEqual({ type: "assets" });
    expect(site).not.toHaveProperty("assets");
  });

  it("give the premium server the website's accounts database, sign-in limit, mail and sender (issue #229)", () => {
    const premium = (config: typeof server | typeof site) => ({
      accounts: config.env.ACCOUNTS,
      codes: config.env.SIGN_IN_CODES,
      email: config.env.EMAIL,
      from: config.env.ACCOUNTS_FROM,
      siteKey: config.env.TURNSTILE_SITE_KEY,
    });

    expect(premium(server)).toStrictEqual(premium(site));
  });

  it("keep the premium server's way in on any hostname off in production", () => {
    expect(server.env.PREMIUM_DEV.value).toBe("off");
    expect(server.env.OAUTH_KV.type).toBe("kv");
  });

  it("give both the premium server's renders and lab runs a minute, and the subscribers' requests a day (issues #222, #230)", () => {
    expect(readRateLimits("mcp")).toMatchObject({
      RENDER_CALLS: { limit: 10, period: 60 },
      LAB_CALLS: { limit: 5, period: 60 },
    });
    expect(server.env.PAID_DAILY_REQUESTS.value).toBe(100_000);
  });

  it("bind Browser Run and cap the day's renders on the MCP server only (issue #230)", () => {
    expect(server.env.DAILY_RENDERS.value).toBe(2000);
    expect(server.env.BROWSER).toStrictEqual({ type: "browser" });
    expect(site.env).not.toHaveProperty("BROWSER");
  });

  it("bind background crawls on the MCP server only (issue #209)", () => {
    expect(server.env.CRAWLS).toStrictEqual({
      type: "workflow",
      name: "agentic-seo-check-crawls",
      worker: server.name,
      exportName: "CrawlWorkflow",
    });
    expect(server.exports.CrawlWorkflow).toStrictEqual({
      type: "workflow",
      name: "agentic-seo-check-crawls",
    });
    expect(site.env).not.toHaveProperty("CRAWLS");
  });

  it("declare the root's cf and wrangler in each Worker's package, which scripts/cf.ts links", () => {
    const root = devDependencies(
      new URL("../../package.json", import.meta.url)
    );

    for (const worker of Object.keys(WORKERS)) {
      expect(
        devDependencies(new URL(`../${worker}/package.json`, import.meta.url))
      ).toStrictEqual({ cf: root["cf"], wrangler: root["wrangler"] });
    }
  });
});
