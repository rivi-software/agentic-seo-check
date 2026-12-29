import { gzipSync } from "node:zlib";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import {
  afterEach,
  assert,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { z } from "zod";

import { REPOSITORY_URL, WEBSITE_URL } from "../src/brand.js";
import { auditSiteBoth } from "../src/core/aeo/audit.js";
import { onCaughtError } from "../src/core/errors.js";
import type { RequestGate } from "../src/core/fetch.js";
import {
  HOSTED_LIMITS,
  hostedFetch,
  hostedUrlProblem,
  siteRefusal,
} from "../src/core/hosted.js";
import type { LhrLike } from "../src/core/lighthouse.js";
import type { LabRunner } from "../src/core/psi.js";
import type { RequestLike, RouteLike } from "../src/core/render-fetch.js";
import { RenderUnavailableError } from "../src/core/render.js";
import type { RenderBrowser } from "../src/core/render.js";
import type { SharedReport } from "../src/core/share.js";
import {
  CallLimitError,
  guarded,
  HOSTED_TOOLS,
  PREMIUM_TOOLS,
  runBackgroundCrawl,
} from "../src/mcp-hosted.js";
import type {
  BackgroundCrawlOptions,
  BackgroundCrawls,
  CrawlState,
} from "../src/mcp-hosted.js";
import { respond, respondAeo } from "../src/mcp-shared.js";
import { createMcpServer } from "../src/mcp.js";
import type {
  HostedCallEnd,
  HostedCallInfo,
  HostedProfile,
} from "../src/mcp.js";
import { instrumentTransport, noteCaughtInCall } from "../src/telemetry/mcp.js";
import type {
  McpFeedback,
  McpToolCall,
  McpUnknownToolCall,
} from "../src/telemetry/mcp.js";
import psiJson from "./fixtures/psi-lhr.json" with { type: "json" };
import { siteRoutes, startFixtureServer } from "./helpers/fixture-server.js";

/** A PageSpeed Insights lab result, as the hosted lab runner answers (issue #222). */
const psiLhr: LhrLike = psiJson;

const USER_AGENT =
  "Mozilla/5.0 (compatible; agentic-seo-check/0.0.0-test; +https://mcp.agentic-seo.rivi.software/crawler)";

interface Route {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
}

/** Every request of the last `serve`, with when it was sent and its headers. */
const sentRequests: { url: string; at: number; headers: Headers }[] = [];

/**
 * The site the core's fetch() sees, by absolute URL ("*" answers every other URL), and the
 * requests it got with their User-Agent.
 */
const serve = (routes: Record<string, Route>) => {
  const requests: { url: string; userAgent: string | null }[] = [];
  sentRequests.length = 0;

  // oxlint-disable-next-line eslint/require-await -- fetch() answers with a promise
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({ url, userAgent: headers.get("user-agent") });
    sentRequests.push({ url, at: performance.now(), headers });
    const route = routes[url] ?? routes["*"];

    return new Response(
      route ? (route.body ?? "") : "<title>Not found</title>",
      {
        status: route ? (route.status ?? 200) : 404,
        headers: {
          "content-type": "text/html; charset=utf-8",
          ...route?.headers,
        },
      }
    );
  });

  return requests;
};

const page = (title: string, body: string, head = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body><h1>${title}</h1>${body}</body></html>`;

interface Profile {
  profile: HostedProfile;
  calls: HostedCallInfo[];
  ends: HostedCallEnd[];
}

/** What the fake browser's route handler is handed: Playwright's route, as render-fetch.ts reads it. */
type FakeRoute = RouteLike & { request: () => RequestLike };

/**
 * A browser with just what renderPage asks of it, which launches nothing: its navigation goes
 * through the context's route, as Browser Run's does, and fails as Chromium's does when the route
 * aborts it. Then it asks the route for each of `subresources`, as a page's scripts and fonts.
 */
const routedBrowser = (subresources: string[] = []): RenderBrowser => {
  let handler: ((route: FakeRoute) => Promise<void>) | undefined;
  let current = "about:blank";

  /** Asks the route for `url`; true when it aborted the request. */
  const ask = async (url: string, navigation: boolean): Promise<boolean> => {
    let aborted = false;

    await handler?.({
      request: () => ({
        url: () => url,
        method: () => "GET",
        allHeaders: () => Promise.resolve({}),
        resourceType: () => (navigation ? "document" : "stylesheet"),
        isNavigationRequest: () => navigation,
        frame: () => ({ parentFrame: () => null }),
      }),
      abort: () => {
        aborted = true;

        return Promise.resolve();
      },
      fulfill: () => Promise.resolve(),
    });

    return aborted;
  };

  const tab = {
    on: () => tab,
    goto: async (url: string) => {
      current = url;

      if (await ask(url, true)) {
        throw new Error(`page.goto: net::ERR_BLOCKED_BY_CLIENT at ${url}`);
      }

      for (const resource of subresources) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- a page's requests, one after another
        await ask(resource, false);
      }

      return null;
    },
    waitForTimeout: () => Promise.resolve(),
    content: () => Promise.resolve("<html></html>"),
    url: () => current,
  };

  const context = {
    route: (_pattern: string, answer: (route: FakeRoute) => Promise<void>) => {
      handler = answer;

      return Promise.resolve();
    },
    routeWebSocket: () => Promise.resolve(),
    newPage: () => Promise.resolve(tab),
  };

  const browser = {
    newContext: () => Promise.resolve(context),
    close: () => Promise.resolve(),
  };

  // SAFETY: renderPage calls only the methods above; the rest of Playwright's Browser is never read.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a stand-in has a part of RenderBrowser only, which TypeScript sees no overlap with
  return browser as unknown as RenderBrowser;
};

/** A browser that is never there, as Browser Run when it has none free. */
const unavailableBrowser = () =>
  vi.fn<() => Promise<RenderBrowser>>(() =>
    Promise.reject(new RenderUnavailableError("No browser is free."))
  );

/** A listed tool's `render` argument, if it has one. */
const renderOf = (tool: { inputSchema: { properties?: object } }) =>
  tool.inputSchema.properties && "render" in tool.inputSchema.properties
    ? tool.inputSchema.properties.render
    : undefined;

/** The premium server's profile: `paid` when the account has a subscription. */
const premiumWith = (
  launch: () => Promise<RenderBrowser>,
  paid?: HostedProfile["paid"],
  options: Parameters<typeof profileWith>[0] = {}
) => {
  const made = profileWith(options);

  return {
    ...made,
    profile: {
      ...made.profile,
      premium: true,
      browser: { launch },
      ...(paid && { paid }),
    },
  };
};

/** A lab that answers with the fixture's PageSpeed Insights result (issue #222). */
const fixtureLab = () =>
  vi.fn<LabRunner>(() => Promise.resolve(structuredClone(psiLhr)));

/** The premium server's profile with `lab` as its lab runner. */
const labWith = (
  lab: LabRunner,
  paid?: HostedProfile["paid"],
  options: Parameters<typeof profileWith>[0] = {}
) => {
  const made = premiumWith(unavailableBrowser(), paid, options);

  return { ...made, profile: { ...made.profile, lab } };
};

/** The listed tools that have `name` among their arguments. */
const toolsWith = (
  tools: { name: string; inputSchema: { properties?: object } }[],
  name: string
) =>
  tools.flatMap((t) =>
    name in (t.inputSchema.properties ?? {}) ? [t.name] : []
  );

/** A hosted profile that lets every call through, with `gate` as the server's own limits. */
const profileWith = (
  options: {
    gate?: RequestGate;
    subresourceGate?: RequestGate;
    refuse?: string;
    sign?: HostedProfile["sign"];
    crawls?: BackgroundCrawls;
  } = {}
): Profile => {
  const calls: HostedCallInfo[] = [];
  const ends: HostedCallEnd[] = [];

  return {
    calls,
    ends,
    profile: {
      userAgent: USER_AGENT,
      sign: options.sign,
      crawls: options.crawls,
      // oxlint-disable-next-line eslint/require-await -- the Worker's startCall awaits its limits
      startCall: async (call) => {
        calls.push(call);

        if (options.refuse) {
          throw new CallLimitError(options.refuse, "caller_calls");
        }

        return {
          gate: options.gate,
          subresourceGate: options.subresourceGate,
          end: (end) => ends.push(end),
        };
      },
    },
  };
};

const connect = async (profile: HostedProfile) => {
  const server = createMcpServer({ hosted: profile });
  const client = new Client({ name: "test-client", version: "0.0.0" });

  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  return client;
};

/**
 * `connect`, with the calls' analytics kept in `calls` (issue #57), and the feedback and the calls
 * to tools the server lacks in theirs (issue #101).
 */
const connectWatched = async (profile: HostedProfile) => {
  const calls: McpToolCall[] = [];
  const feedback: McpFeedback[] = [];
  const unknown: McpUnknownToolCall[] = [];
  const server = createMcpServer({ hosted: profile });
  const client = new Client({ name: "test-client", version: "0.0.0" });

  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  instrumentTransport(
    serverTransport,
    {
      toolCall: (call) => calls.push(call),
      initialize: () => {
        // The tests here read the calls only.
      },
      feedback: (report) => feedback.push(report),
      unknownTool: (call) => unknown.push(call),
    },
    HOSTED_TOOLS
  );
  await client.connect(clientTransport);

  return { client, calls, feedback, unknown };
};

/** The conversation an answer ends with (issue #101). */
const conversationOf = (result: Awaited<ReturnType<Client["callTool"]>>) => {
  const last = CallToolResultSchema.parse(result).content.at(-1);
  assert(last?.type === "text", "the last content block is text");

  return z.object({ conversation_id: z.string() }).parse(JSON.parse(last.text))
    .conversation_id;
};

/** A UUIDv7, as the hosted server issues conversations' ids. */
const UUID_V7 =
  /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u;

const textOf = (result: Awaited<ReturnType<Client["callTool"]>>) => {
  const [first] = CallToolResultSchema.parse(result).content;
  assert(first?.type === "text", "the first content block is text");

  return first.text;
};

const Findings = z.object({
  findings: z.array(
    z.object({
      rule: z.string(),
      message: z.string(),
      evidence: z.record(z.string(), z.unknown()).optional(),
    })
  ),
});

const SiteFindings = z.object({
  siteFindings: z.array(
    z.object({
      rule: z.string(),
      message: z.string(),
      evidence: z.record(z.string(), z.unknown()).optional(),
    })
  ),
});

/** Each tool's argument names, sorted, by tool. */
const namedArguments = (entries: [string, Iterable<string>][]) =>
  Object.fromEntries(
    entries.map(([tool, names]) => [tool, [...names].toSorted()])
  );

const rulesOf = (findings: { rule: string }[]) => findings.map((f) => f.rule);

/** The pages of a list on one site (issue #231), and the site they are on. */
const LISTED = ["https://shop.example.com/a", "https://shop.example.com/b"];
const Pages = z.object({ pages: z.array(z.object({ url: z.string() })) });

const serveListed = () =>
  serve({
    "https://shop.example.com/": {
      body: page("Shop home page for the fixture", '<a href="/c">C</a>'),
    },
    "https://shop.example.com/a": {
      body: page("Page A of the fixture", '<a href="/missing">Gone</a>'),
    },
    "https://shop.example.com/b": {
      body: page("Page B of the fixture", '<a href="/">Home</a>'),
    },
    "https://shop.example.com/c": {
      body: page("Page C of the fixture", '<a href="/">Home</a>'),
    },
  });

/** A page, a competitor's with a table, and a site whose robots.txt keeps every crawler out. */
const serveCompared = () =>
  serve({
    "https://shop.example.com/widgets": {
      body: page("Widgets for every bench", "<p>Our widgets.</p>"),
    },
    "https://rival.example.com/robots.txt": {
      headers: { "content-type": "text/plain" },
      body: "User-agent: *\nAllow: /\n",
    },
    "https://rival.example.com/widgets": {
      body: page(
        "Widgets compared",
        "<table><tr><th>Size</th></tr><tr><td>Medium</td></tr></table>"
      ),
    },
    "https://closed.example.org/robots.txt": {
      headers: { "content-type": "text/plain" },
      body: "User-agent: *\nDisallow: /\n",
    },
    "https://closed.example.org/widgets": {
      body: page("A page robots.txt keeps out", ""),
    },
  });

const COMPARED = {
  url: "https://shop.example.com/widgets",
  competitors: [
    "https://rival.example.com/widgets",
    "https://closed.example.org/widgets",
  ],
  context: "compare a product page with two rivals",
};

describe("the hosted server", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("its address rules", () => {
    it("allows http and https URLs on public hostnames", () => {
      for (const url of [
        "https://www.example.com/page?q=1",
        "http://example.co.uk:8080/",
        "https://shop.example.com./",
      ]) {
        expect(hostedUrlProblem(new URL(url))).toBeUndefined();
      }
    });

    it("refuses other schemes, credentials, IP addresses and local names", () => {
      const problems = Object.fromEntries(
        [
          "ftp://example.com/",
          "https://user:secret@example.com/",
          "http://127.0.0.1/",
          "http://2130706433/",
          "http://[::1]:3000/",
          "http://localhost:3000/",
          "http://app.localhost/",
          "http://printer.local/",
          "http://metadata.google.internal/",
          "http://intranet/",
        ].map((url) => [url, hostedUrlProblem(new URL(url))])
      );

      expect(problems).toMatchObject({
        "ftp://example.com/": expect.stringContaining(
          "http and https URLs only"
        ),
        "https://user:secret@example.com/":
          expect.stringContaining("credentials"),
        "http://127.0.0.1/": expect.stringContaining("not IP addresses"),
        "http://2130706433/": expect.stringContaining(
          "not IP addresses (127.0.0.1)"
        ),
        "http://[::1]:3000/": expect.stringContaining("not IP addresses"),
        "http://localhost:3000/": expect.stringContaining(
          "cannot reach localhost"
        ),
        "http://app.localhost/": expect.stringContaining("cannot reach"),
        "http://printer.local/": expect.stringContaining("cannot reach"),
        "http://metadata.google.internal/":
          expect.stringContaining("cannot reach"),
        "http://intranet/": expect.stringContaining("cannot reach intranet"),
      });
    });

    it("waits at most 30 s for Crawl-delay in a crawl, every site's together", async () => {
      vi.useFakeTimers();
      onTestFinished(() => {
        vi.useRealTimers();
      });

      serve({
        "https://a.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nCrawl-delay: 20\n",
        },
        "https://b.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nCrawl-delay: 20\n",
        },
      });

      const { gate } = hostedFetch({ userAgent: USER_AGENT, crawl: true });
      assert(gate, "a hosted call has a gate");
      const first = gate.beforeRequest(new URL("https://a.example.com/"));
      await vi.advanceTimersByTimeAsync(20_000);

      await expect(first).resolves.toBeUndefined();
      await expect(
        gate.beforeRequest(new URL("https://b.example.com/"))
      ).resolves.toMatchObject({
        scope: "host",
        message: expect.stringContaining("at most 30 s in all for Crawl-delay"),
      });
    });

    it("gives a render's subresources a gate that obeys robots.txt and the URL rules, and asks the subresource limits rather than the call's", async () => {
      serve({
        "https://fonts.example.net/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nDisallow: /private\n",
        },
      });

      const asked: { by: string; url: string }[] = [];

      const limits = (by: string): RequestGate => ({
        beforeRequest: (url) => {
          asked.push({ by, url: url.href });
        },
      });

      const { subresourceGate } = hostedFetch({
        userAgent: USER_AGENT,
        crawl: false,
        limits: limits("call"),
        subresourceLimits: limits("subresources"),
      });

      assert(subresourceGate, "a render's call has a subresource gate");

      await expect(
        subresourceGate.beforeRequest(
          new URL("https://fonts.example.net/a.css")
        )
      ).resolves.toBeUndefined();
      await expect(
        subresourceGate.beforeRequest(
          new URL("https://fonts.example.net/private/b.css")
        )
      ).resolves.toMatchObject({ reason: "robots_txt" });
      await expect(
        subresourceGate.beforeRequest(new URL("http://127.0.0.1/x.js"))
      ).resolves.toMatchObject({ reason: "address" });

      // robots.txt and the font: the subresource limits, never the call's.
      expect(asked).toStrictEqual([
        { by: "subresources", url: "https://fonts.example.net/robots.txt" },
        { by: "subresources", url: "https://fonts.example.net/a.css" },
      ]);
      expect(
        hostedFetch({ userAgent: USER_AGENT, crawl: false }).subresourceGate
      ).toBeUndefined();
    });

    it("gives the lab a gate that obeys robots.txt and the URL rules, and asks no limits, since Google's servers visit the page (issue #222)", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nDisallow: /private\n",
        },
      });

      const asked: string[] = [];

      const { labGate } = hostedFetch({
        userAgent: USER_AGENT,
        crawl: false,
        limits: {
          beforeRequest: (url) => {
            asked.push(url.href);
          },
        },
      });

      assert(labGate, "a hosted fetch has a lab gate");

      await expect(
        labGate.beforeRequest(new URL("https://shop.example.com/"))
      ).resolves.toBeUndefined();
      await expect(
        labGate.beforeRequest(new URL("https://shop.example.com/private/a"))
      ).resolves.toMatchObject({ reason: "robots_txt" });
      await expect(
        labGate.beforeRequest(new URL("http://127.0.0.1/"))
      ).resolves.toMatchObject({ reason: "address" });

      // robots.txt is a request this server sends, so the limits count it; the page is Google's.
      expect(asked).toStrictEqual(["https://shop.example.com/robots.txt"]);
    });

    it("tells a site's refusal from its page", () => {
      const url = new URL("https://www.example.com/a");

      const answer = (status: number, headers: Record<string, string> = {}) =>
        siteRefusal(url, { status, headers: new Headers(headers) });

      expect(answer(200)).toBeUndefined();
      expect(answer(404)).toBeUndefined();
      expect(answer(403)?.scope).toBe("url");
      expect(answer(429)?.scope).toBe("host");
      expect(answer(403, { "cf-mitigated": "challenge" })?.scope).toBe("host");
    });
  });

  describe("its MCP tools", () => {
    it("lists the local server's tools that work without the user's machine, capped", async () => {
      const client = await connect(profileWith().profile);
      const { tools } = await client.listTools();

      expect(tools.map((t) => t.name).toSorted()).toStrictEqual([
        "send_feedback",
        "seo_aeo_audit",
        "seo_audit_page",
        "seo_compare_pages",
        "seo_crawl_result",
        "seo_crawl_site",
        "seo_list_rules",
        "seo_share_report",
        "seo_start_crawl",
      ]);

      const inputs = tools.flatMap((t) =>
        Object.keys(t.inputSchema.properties ?? {})
      );

      for (const left of [
        "render",
        "lighthouse",
        "formFactor",
        "userAgent",
        "headers",
        "aiBots",
        "dir",
        "respectRobots",
      ]) {
        expect(inputs).not.toContain(left);
      }

      const crawl = tools.find((t) => t.name === "seo_crawl_site");
      const pageTool = tools.find((t) => t.name === "seo_audit_page");

      expect(crawl?.inputSchema.properties).toMatchObject({
        maxPages: { maximum: 100, default: 100 },
        maxDepth: { maximum: 5, default: 5 },
        concurrency: { maximum: 4 },
        includePatterns: { maxItems: 20, items: { maxLength: 200 } },
        timeoutMs: { maximum: 15_000 },
      });
      expect(pageTool?.inputSchema.properties).toMatchObject({
        html: { maxLength: HOSTED_LIMITS.maxHtmlChars },
      });
      expect(pageTool?.description).toContain(
        "npx -y @rivi-software/agentic-seo-check mcp"
      );
      expect(pageTool?.description).not.toContain("localhost dev server");
    });

    it("counts every tool it lists in its analytics, with its arguments and description (issues #57, #84, #101)", async () => {
      const client = await connect(profileWith().profile);
      const { tools } = await client.listTools();

      expect(
        namedArguments(
          [...HOSTED_TOOLS].map(([tool, counted]) => [tool, counted.arguments])
        )
      ).toStrictEqual(
        namedArguments(
          tools.map((t) => [
            t.name,
            Object.keys(t.inputSchema.properties ?? {}),
          ])
        )
      );

      for (const tool of tools) {
        expect(HOSTED_TOOLS.get(tool.name)?.description).toBe(tool.description);
        expect(tool.inputSchema.properties).toMatchObject({
          llm_model: { type: "string", maxLength: HOSTED_LIMITS.maxModelChars },
          conversation_id: { type: "string" },
        });
        expect(tool.inputSchema.required).not.toContain("llm_model");
        expect(tool.inputSchema.required).not.toContain("conversation_id");
      }

      // The audit tools list `context` as required, so agents fill it in (issue #101).
      for (const tool of tools.filter((t) => t.name.startsWith("seo_"))) {
        expect(tool.inputSchema.properties).toHaveProperty("context", {
          type: "string",
          maxLength: HOSTED_LIMITS.maxContextChars,
          description: expect.stringContaining("never by name"),
        });
        expect(tool.inputSchema.required).toContain("context");
      }
    });

    it("answers a call without `context`, or with one it cannot read, and keeps 300 characters of a long one (issue #101)", async () => {
      const { client, calls } = await connectWatched(profileWith().profile);

      const answers = await Promise.all(
        [{}, { context: 42 }, { context: "re-check ".repeat(500) }].map(
          (extra) =>
            client.callTool({
              name: "seo_list_rules",
              arguments: { rule: "title.missing", ...extra },
            })
        )
      );

      expect(answers.map((a) => a.isError)).toStrictEqual([
        undefined,
        undefined,
        undefined,
      ]);
      expect(calls.map((c) => c.intent?.length)).toStrictEqual([
        undefined,
        undefined,
        300,
      ]);
    });

    it("answers each call in a conversation, which the agent continues by sending its id back (issue #101)", async () => {
      const connection = "01a1ccb2-c50e-77f6-9996-449b3851a46d";
      const { client, calls } = await connectWatched(profileWith().profile);

      const call = (conversation?: string) =>
        client.callTool({
          name: "seo_list_rules",
          arguments: {
            rule: "title.missing",
            context: "look up a rule",
            ...(conversation && { conversation_id: conversation }),
          },
        });

      const first = conversationOf(await call());
      const echoed = conversationOf(await call(` ${first.toUpperCase()} `));
      const madeUp = conversationOf(await call("conv-1"));

      // A connection's session: a call that sends no conversation back joins it.
      const joined = await connectWatched({
        ...profileWith().profile,
        connection,
      });

      const inConnection = conversationOf(
        await joined.client.callTool({ name: "seo_list_rules", arguments: {} })
      );

      expect([first, madeUp]).toStrictEqual([
        expect.stringMatching(UUID_V7),
        expect.stringMatching(UUID_V7),
      ]);
      // A made-up id is no conversation the server issued: the answer starts a new one.
      expect(madeUp).not.toBe(first);
      expect([
        echoed,
        inConnection,
        joined.calls[0]?.conversationId,
      ]).toStrictEqual([first, connection, connection]);
      expect(calls.map((c) => c.conversationId)).toStrictEqual([
        first,
        first,
        madeUp,
      ]);
    });

    it("ends an error's answer with its conversation too, after the error", async () => {
      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "http://localhost:3000/" },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toContain("cannot reach localhost");
      expect(conversationOf(result)).toMatch(UUID_V7);
    });

    it("tells its analytics the model, the client's word over the agent's, and only an id's shape (issue #101)", async () => {
      const { client, calls } = await connectWatched(profileWith().profile);

      const call = (model: string | number, codexModel?: string) =>
        client.callTool({
          name: "seo_list_rules",
          arguments: { rule: "title.missing", llm_model: model },
          ...(codexModel && {
            _meta: { "x-codex-turn-metadata": { model: codexModel } },
          }),
        });

      await call("claude-opus-4-8");
      await call("claude-opus-4-8", "gpt-5.2-codex");
      await Promise.all(
        [
          "unknown",
          "shop.example.com",
          "jo@example.org",
          "us.anthropic.claude-sonnet-4-5-v1:0",
          "/Users/someone/model",
          42,
        ].map((dropped) => call(dropped))
      );

      expect(calls).toHaveLength(8);
      expect(calls.flatMap((c) => (c.model ? [c.model] : []))).toStrictEqual([
        { id: "claude-opus-4-8", source: "self_reported" },
        { id: "gpt-5.2-codex", source: "client_metadata" },
      ]);
    });

    it("sends an agent's feedback as feedback, not a tool call, and counts it against the caller (issue #101)", async () => {
      const { profile, calls: started } = profileWith();
      const { client, calls, feedback } = await connectWatched(profile);

      const result = await client.callTool({
        name: "send_feedback",
        arguments: {
          feedback_type: "missing_capability",
          summary: "No tool to audit a directory of built HTML.",
          tool_name: "seo_audit_page",
          sentiment: "neutral",
          task_completed: false,
        },
      });

      // A name in a tool's shape that is none of the server's tools may name a business.
      await client.callTool({
        name: "send_feedback",
        arguments: {
          feedback_type: "praise",
          summary: "The fixes were exact.",
          tool_name: "AcmeBakery",
        },
      });

      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain("Your feedback was recorded");
      expect(calls).toStrictEqual([]);
      expect(feedback).toMatchObject([
        {
          tool: "send_feedback",
          isError: false,
          conversationId: expect.stringMatching(UUID_V7),
          report: {
            type: "missing_capability",
            summary: "No tool to audit a directory of built HTML.",
            tool: "seo_audit_page",
            sentiment: "neutral",
            taskCompleted: false,
          },
        },
        { report: { type: "praise", tool: "other" } },
      ]);
      expect(started).toMatchObject([
        { tool: "send_feedback", fetches: false },
        { tool: "send_feedback", fetches: false },
      ]);
    });

    it("tells its analytics of a call to a tool it lacks, by a name in a tool's shape (issue #101)", async () => {
      const { client, calls, unknown } = await connectWatched(
        profileWith().profile
      );

      await client.callTool({
        name: "seo_audit_directory",
        arguments: { dir: "dist" },
      });
      await client.callTool({ name: "shop.example.com", arguments: {} });

      expect(calls).toStrictEqual([]);
      expect(unknown.map((u) => u.tool)).toStrictEqual([
        "seo_audit_directory",
        "other",
      ]);
      expect(JSON.stringify(unknown)).not.toContain("example");
    });

    it("tells its analytics what an audit found and the options it ran with, never a value (issue #84)", async () => {
      serve({
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", ""),
        },
      });

      const { client, calls } = await connectWatched(profileWith().profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: {
          url: "https://shop.example.com/",
          keyword: "blue widgets",
          format: "markdown",
          context:
            'Check https://shop.example.com/ and café.fr for the "Acme" launch, fix meta-description.missing on bäckerei-müller.de, then mail jo@example.org',
          unknownOption: "https://shop.example.com/secret",
        },
      });

      expect(result.isError).toBeFalsy();
      expect(calls).toMatchObject([
        {
          tool: "seo_audit_page",
          isError: false,
          arguments: ["context", "format", "keyword", "url"],
          inputKeys: ["context", "format", "keyword", "url", "[redacted]"],
          description: expect.stringContaining("Audit a single page"),
          intent:
            "Check <url> and <host> for the <text> launch, fix meta-description.missing on <host>, then mail <email>",
          properties: {
            target: "url",
            score: expect.any(Number),
            errors: expect.any(Number),
            warnings: expect.any(Number),
            infos: expect.any(Number),
            rules: expect.arrayContaining(["meta-description.missing"]),
            format: "markdown",
            detail: "compact",
            recheck: false,
          },
        },
      ]);
      expect(calls[0]?.properties?.page_detail).toBeUndefined();

      const sent = JSON.stringify(calls);

      for (const value of [
        "shop.example.com",
        "café",
        "bäckerei",
        "müller",
        "blue widgets",
        "jo@example.org",
        "unknownOption",
      ]) {
        expect(sent).not.toContain(value);
      }
    });

    it("tells its analytics what a re-check found (issue #84)", async () => {
      const html = page("Shop home page for the fixture", '<img src="a.png">');
      const { client, calls } = await connectWatched(profileWith().profile);
      const Ids = z.object({ findings: z.array(z.object({ id: z.string() })) });

      const first = await client.callTool({
        name: "seo_audit_page",
        arguments: { html, baseUrl: "https://a.example.com/" },
      });

      const ids = Ids.parse(first.structuredContent).findings.map((f) => f.id);

      await client.callTool({
        name: "seo_audit_page",
        arguments: { html, baseUrl: "https://a.example.com/", baseline: ids },
      });

      expect(ids).not.toHaveLength(0);
      expect(calls.map((c) => c.properties)).toMatchObject([
        { target: "html", recheck: false },
        {
          target: "html",
          recheck: true,
          baseline_fixed: 0,
          baseline_open: ids.length,
          baseline_new: 0,
        },
      ]);
      expect(calls[0]?.properties?.baseline_open).toBeUndefined();
    });

    it("tells its analytics why a call stopped: a limit, robots.txt, an address (issue #84)", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          body: "User-agent: *\nDisallow: /\n",
          headers: { "content-type": "text/plain" },
        },
        "*": { body: page("Shop home page for the fixture", "") },
      });

      const limited = await connectWatched({
        userAgent: USER_AGENT,
        // oxlint-disable-next-line eslint/require-await -- the Worker's startCall awaits its limits
        startCall: async () => {
          throw new CallLimitError(
            "This address has audited 10 different sites on the hosted server today.",
            "caller_sites"
          );
        },
      });

      const open = await connectWatched(profileWith().profile);

      await limited.client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });
      await open.client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });
      await open.client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "http://localhost:3000/" },
      });

      expect(
        [...limited.calls, ...open.calls].map((c) => [
          c.tool,
          c.errorType,
          c.properties?.reason,
        ])
      ).toStrictEqual([
        ["seo_audit_page", "rate_limited", "caller_sites"],
        ["seo_audit_page", "permission", "robots_txt"],
        ["seo_crawl_site", "validation", "address"],
      ]);
    });

    it("tells its analytics what was wrong with a call's input, and takes a rule category (issue #121)", async () => {
      const { client, calls } = await connectWatched(profileWith().profile);
      const html = page("Shop home page for the fixture", "");

      // Each call's arguments, as an agent might send them, in order.
      const inputs: [string, object][] = [
        ["seo_audit_page", {}],
        ["seo_aeo_audit", { url: "https://shop.example.com/", html }],
        ["seo_audit_page", { html, rules: ["title.too-lng"] }],
        ["seo_audit_page", { html, rules: ["aeo"] }],
        ["seo_aeo_audit", { html, rules: ["structured-data"] }],
        ["seo_audit_page", { url: "not a URL" }],
      ];

      for (const [name, args] of inputs) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- in order, as the expected list reads
        await client.callTool({ name, arguments: { ...args } });
      }

      const byCategory = await client.callTool({
        name: "seo_audit_page",
        arguments: { html: page("Home", ""), rules: ["title"] },
      });

      expect(
        calls.map((c) => [c.tool, c.errorType, c.properties?.reason])
      ).toStrictEqual([
        ["seo_audit_page", "validation", "target"],
        ["seo_aeo_audit", "validation", "target"],
        ["seo_audit_page", "validation", "unknown_rules"],
        ["seo_audit_page", "validation", "other_audit_rules"],
        ["seo_aeo_audit", "validation", "other_audit_rules"],
        // The schema refused it: no tool ran to give a reason.
        ["seo_audit_page", "validation", undefined],
        ["seo_audit_page", undefined, undefined],
      ]);
      expect(
        rulesOf(Findings.parse(byCategory.structuredContent).findings)
      ).toStrictEqual(["title.generic", "title.too-short"]);
    });

    it("tells its analytics why a crawl stopped partway, though the call answered (issue #94)", async () => {
      serve({
        "https://shop.example.com/": {
          body: page(
            "Shop home page for the fixture",
            '<a href="/a">A</a> <a href="/b">B</a>'
          ),
        },
        "https://shop.example.com/a": { status: 429, body: "slow down" },
        "https://shop.example.com/b": {
          body: page("Page B of the fixture", '<a href="/">Home</a>'),
        },
      });

      const { profile, ends } = profileWith();
      const { client, calls } = await connectWatched(profile);
      const site = { url: "https://shop.example.com/", concurrency: 1 };

      await client.callTool({ name: "seo_crawl_site", arguments: site });
      await client.callTool({
        name: "seo_aeo_audit",
        arguments: { ...site, crawl: true },
      });

      serve({
        "*": { body: page("Shop home page for the fixture", "") },
      });

      await client.callTool({ name: "seo_crawl_site", arguments: site });

      expect(
        calls.map((c) => [
          c.tool,
          c.isError,
          c.properties?.reason,
          z
            .array(z.string())
            .parse(c.properties?.rules)
            .filter((rule) => rule.endsWith("crawl-stopped")),
        ])
      ).toStrictEqual([
        ["seo_crawl_site", false, "http_429", ["site.crawl-stopped"]],
        ["seo_aeo_audit", false, "http_429", ["aeo.crawl-stopped"]],
        ["seo_crawl_site", false, undefined, []],
      ]);
      expect(ends.map((e) => e.outcome)).toStrictEqual(["ok", "ok", "ok"]);
    });

    it("names every tool in its annotations and links each audit to its docs", async () => {
      const client = await connect(profileWith().profile);
      const { tools } = await client.listTools();

      for (const tool of tools) {
        // Every tool reads, but send_feedback, which records what the agent sent (issue #101),
        // seo_share_report, which keeps a report on the website, and seo_start_crawl, which keeps
        // a crawl's result (issue #209). Each sets all four hints, as OpenAI's plugin guidelines ask.
        const keeps = ["seo_share_report", "seo_start_crawl"].includes(
          tool.name
        );

        const reads = tool.name !== "send_feedback" && !keeps;
        // The rule list and a crawl's result read the server's own, not the web.
        const own = ["seo_list_rules", "seo_crawl_result"].includes(tool.name);

        expect({ tool: tool.name, ...tool.annotations }).toStrictEqual({
          tool: tool.name,
          title: tool.title,
          readOnlyHint: reads,
          destructiveHint: false,
          idempotentHint: reads,
          openWorldHint: keeps || (reads && !own),
        });
      }

      for (const tool of tools.filter(
        (t) => t.name.startsWith("seo_") && t.name !== "seo_list_rules"
      )) {
        expect(tool.description).toContain(`${REPOSITORY_URL}#hosted-server`);
        expect(tool.description).toContain(`${WEBSITE_URL}/rules`);
      }
    });

    it("shares both audits of a page through the server's own store, as one call", async () => {
      serve({
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", ""),
        },
      });

      const { profile, calls, ends } = profileWith();
      const shared: SharedReport[] = [];

      const client = await connect({
        ...profile,
        // oxlint-disable-next-line eslint/require-await -- the Worker's keeps the report in R2
        share: async (report) => {
          shared.push(report);

          return {
            url: "https://agentic-seo.org/report/AAAAAAAAAAAAAAAAAAAAAA",
            expiresAt: "2026-12-21T00:00:00.000Z",
          };
        },
      });

      const result = await client.callTool({
        name: "seo_share_report",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(result.structuredContent).toMatchObject({
        url: "https://agentic-seo.org/report/AAAAAAAAAAAAAAAAAAAAAA",
        kind: "page",
      });
      expect(shared.map((r) => [r.seo.kind, r.aeo.kind])).toStrictEqual([
        ["page", "aeo"],
      ]);
      expect(calls).toMatchObject([
        { tool: "seo_share_report", fetches: true, crawl: false },
      ]);
      expect(ends).toStrictEqual([{ outcome: "ok", pages: 1 }]);
    });

    it("says sharing is off on a server without a store, before the call counts", async () => {
      const { profile, calls } = profileWith();
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_share_report",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(result.isError).toBeTruthy();
      expect(JSON.stringify(result.content)).toContain("switched off");
      expect(calls).toStrictEqual([]);
    });

    it("audits inline HTML as a call that requests nothing", async () => {
      const { profile, calls, ends } = profileWith();
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: {
          html: "<html><head><title>React App</title></head><body></body></html>",
          baseUrl: "https://a.example.com/",
        },
      });

      expect(result.isError).toBeFalsy();
      expect(
        rulesOf(Findings.parse(result.structuredContent).findings)
      ).toContain("title.generic");
      expect(calls).toStrictEqual([
        { tool: "seo_audit_page", fetches: false, crawl: false, host: null },
      ]);
      expect(ends).toStrictEqual([{ outcome: "ok", pages: 1 }]);
    });

    it("answers a call the server refuses with the refusal", async () => {
      const client = await connect(
        profileWith({ refuse: "This address has started 30 tool calls." })
          .profile
      );

      const result = await client.callTool({
        name: "seo_list_rules",
        arguments: { rule: "title.missing" },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toBe(
        "Agentic SEO Check error: This address has started 30 tool calls."
      );
    });

    it("tells its analytics a limit from a site's refusal", async () => {
      serve({ "*": { body: page("Shop home page for the fixture", "") } });

      const limited = await connectWatched(
        profileWith({ refuse: "This address has started 30 tool calls." })
          .profile
      );

      const refused = await connectWatched(
        profileWith({
          gate: {
            beforeRequest: () => ({
              scope: "host",
              message: "The site answered 403 to the hosted server.",
            }),
          },
        }).profile
      );

      await limited.client.callTool({
        name: "seo_list_rules",
        arguments: { rule: "title.missing" },
      });
      await refused.client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(
        [...limited.calls, ...refused.calls].map((c) => [
          c.tool,
          c.isError,
          c.errorType,
        ])
      ).toStrictEqual([
        ["seo_list_rules", true, "rate_limited"],
        ["seo_audit_page", true, "permission"],
      ]);
    });

    it("tells its analytics a failure of its own state from a limit (issue #93)", async () => {
      const { client, calls } = await connectWatched({
        userAgent: USER_AGENT,
        // oxlint-disable-next-line eslint/require-await -- the Worker's startCall awaits its limits
        startCall: async () => {
          throw new Error("Durable Object reset because its code was updated.");
        },
      });

      const result = await client.callTool({
        name: "seo_list_rules",
        arguments: { rule: "title.missing" },
      });

      expect(textOf(result)).toBe(
        "Agentic SEO Check error: Durable Object reset because its code was updated."
      );
      expect(
        calls.map((c) => [c.errorType, c.properties?.reason, c.error])
      ).toStrictEqual([["internal", undefined, expect.any(Error)]]);
    });

    it("answers a tool that throws as the server's failure, and arguments the schema refuses as the caller's (issue #93)", async () => {
      // A tool that answers through the guard every hosted tool answers through, whose work throws
      // as a bug would.
      const server = new McpServer({ name: "guard-test", version: "1.0.0" });

      server.registerTool(
        "seo_list_rules",
        { inputSchema: { rule: z.string() } },
        () =>
          guarded(() => {
            throw new RangeError("Invalid array length");
          })
      );

      const calls: McpToolCall[] = [];
      const client = new Client({ name: "test-client", version: "0.0.0" });

      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();

      await server.connect(serverTransport);
      instrumentTransport(
        serverTransport,
        {
          toolCall: (call) => calls.push(call),
          initialize: () => {
            // The test reads the calls only.
          },
        },
        HOSTED_TOOLS
      );
      await client.connect(clientTransport);

      const thrown = await client.callTool({
        name: "seo_list_rules",
        arguments: { rule: "title.missing" },
      });

      await client.callTool({
        name: "seo_list_rules",
        arguments: { rule: 42 },
      });

      expect(textOf(thrown)).toBe(
        "Agentic SEO Check error: Invalid array length"
      );
      expect(calls.map((c) => [c.isError, c.errorType, c.error])).toStrictEqual(
        [
          [true, "internal", expect.any(RangeError)],
          [true, "validation", undefined],
        ]
      );
    });

    it("answers a call whose end the server could not record, and tells it the end once", async () => {
      serve({
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", ""),
        },
      });

      const ends: HostedCallEnd[] = [];

      // Error tracking hears the record it lost, with the call (issue #93).
      onCaughtError(noteCaughtInCall);
      onTestFinished(() => onCaughtError(undefined));

      const { client, calls } = await connectWatched({
        userAgent: USER_AGENT,
        // oxlint-disable-next-line eslint/require-await -- the Worker's startCall awaits its limits
        startCall: async () => ({
          end: (end) => {
            ends.push(end);
            throw new TypeError("An index is longer than 96 bytes.");
          },
        }),
      });

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(result.isError).toBeFalsy();
      expect(
        Findings.parse(result.structuredContent).findings
      ).not.toHaveLength(0);
      expect(ends).toStrictEqual([{ outcome: "ok", pages: 1 }]);
      expect(calls[0]?.caught).toStrictEqual([
        { task: "call_record", error: expect.any(TypeError) },
      ]);
    });

    it("refuses a URL it may not request before the call starts", async () => {
      const requests = serve({});
      const { profile, calls } = profileWith();
      const client = await connect(profile);

      const results = await Promise.all(
        [
          ["seo_audit_page", "http://localhost:3000/"],
          ["seo_crawl_site", "http://192.168.1.10/"],
          ["seo_aeo_audit", "file:///etc/passwd"],
        ].map(([name, url]) =>
          client.callTool({ name: name ?? "", arguments: { url } })
        )
      );

      expect(results.map((r) => r.isError)).toStrictEqual([true, true, true]);
      expect(results.map(textOf)).toStrictEqual([
        expect.stringContaining("cannot reach localhost"),
        expect.stringContaining("not IP addresses (192.168.1.10)"),
        expect.stringContaining("http and https URLs only"),
      ]);
      expect(calls).toStrictEqual([]);
      expect(requests).toStrictEqual([]);
    });

    it("caps the inputs a call can make the server work on", async () => {
      const client = await connect(profileWith().profile);

      const tooMany = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://www.example.com/", maxPages: 101 },
      });

      const tooLong = await client.callTool({
        name: "seo_audit_page",
        arguments: { html: "x".repeat(HOSTED_LIMITS.maxHtmlChars + 1) },
      });

      expect(tooMany.isError).toBeTruthy();
      expect(tooLong.isError).toBeTruthy();
    });

    it("requests with its own User-Agent and reads the first 2 MB of a page", async () => {
      const big = page(
        "Widgets for every workshop",
        `<p>${"Blue widgets for workshops. ".repeat(100_000)}</p>`
      );

      const requests = serve({ "https://shop.example.com/": { body: big } });
      const { profile, calls, ends } = profileWith();
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });

      const { findings } = Findings.parse(result.structuredContent);

      expect(requests).toStrictEqual([
        { url: "https://shop.example.com/robots.txt", userAgent: USER_AGENT },
        { url: "https://shop.example.com/", userAgent: USER_AGENT },
      ]);
      expect(calls).toStrictEqual([
        {
          tool: "seo_audit_page",
          fetches: true,
          crawl: false,
          host: "shop.example.com",
        },
      ]);
      expect(ends).toStrictEqual([{ outcome: "ok", pages: 1 }]);
      expect(
        findings.find((f) => f.rule === "response.truncated")
      ).toMatchObject({
        message:
          "The audit read the first 2.0 MB of the page and stopped there.",
      });
    });

    it("says a site turned it away rather than auditing the refusal", async () => {
      serve({
        "https://a.example.com/": { status: 403, body: page("Forbidden", "") },
        "https://b.example.com/": { status: 429, body: "slow down" },
        "https://c.example.com/": {
          status: 403,
          headers: { "cf-mitigated": "challenge" },
          body: page("Just a moment...", ""),
        },
        "https://d.example.com/": {
          status: 503,
          body: page("Just a moment...", ""),
        },
      });

      const { profile, ends } = profileWith();
      const client = await connect(profile);

      const texts = await Promise.all(
        ["a", "b", "c", "d"].map(async (host) =>
          textOf(
            await client.callTool({
              name: "seo_audit_page",
              arguments: { url: `https://${host}.example.com/` },
            })
          )
        )
      );

      expect(texts).toStrictEqual([
        expect.stringContaining("answered the hosted server with HTTP 403"),
        expect.stringContaining("answered the hosted server with HTTP 429"),
        expect.stringContaining(
          "with a challenge page (cf-mitigated: challenge)"
        ),
        expect.stringContaining(
          'with a challenge page ("Just a moment...", HTTP 503)'
        ),
      ]);
      expect(ends.map((e) => e.outcome)).toStrictEqual([
        "refused",
        "refused",
        "refused",
        "refused",
      ]);
      // The site decides what it serves: the refusal names no way around it.
      expect(texts.join("\n")).not.toContain("local server");
    });

    it("leaves the links it may not request unchecked, never broken", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        "https://shop.example.com/": {
          body: page(
            "Shop home page for the fixture",
            '<a href="/forbidden">Members</a> <a href="/missing">Gone</a> <a href="http://192.168.1.10/admin">Router</a> <a href="http://intranet/wiki">Wiki</a> <a href="https://blocked.example.org/">Elsewhere</a>'
          ),
        },
        "https://shop.example.com/forbidden": {
          status: 403,
          body: page("Forbidden", ""),
        },
        "https://blocked.example.org/": {
          status: 403,
          body: page("Forbidden", ""),
        },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: {
          url: "https://shop.example.com/",
          checkExternalLinks: true,
          pageDetail: "full",
          detail: "full",
        },
      });

      const { siteFindings } = SiteFindings.parse(result.structuredContent);

      const broken = JSON.stringify(
        siteFindings.filter((f) => f.rule.startsWith("site.broken"))
      );

      expect(broken).toContain("https://shop.example.com/missing");
      expect(
        [
          "/forbidden",
          "192.168.1.10",
          "intranet",
          "blocked.example.org",
        ].filter((target) => broken.includes(target))
      ).toStrictEqual([]);
      expect(rulesOf(siteFindings)).not.toContain("site.crawl-stopped");
    });

    it("stops a crawl the server's limit for the site ends, and says so", async () => {
      const links = Array.from(
        { length: 8 },
        (_, i) => `<a href="/page-${i}">Page ${i}</a>`
      ).join(" ");

      const pages = Object.fromEntries(
        Array.from({ length: 8 }, (_, i) => [
          `https://shop.example.com/page-${i}`,
          {
            body: page(
              `Page number ${i} of the fixture`,
              '<a href="/">Home</a>'
            ),
          },
        ])
      );

      serve({
        ...pages,
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", links),
        },
        "https://shop.example.com/sitemap.xml": {
          headers: { "content-type": "application/xml" },
          body: `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from(
            { length: 8 },
            (_, i) => `<url><loc>https://shop.example.com/page-${i}</loc></url>`
          ).join(
            ""
          )}<url><loc>https://shop.example.com/only-in-sitemap</loc></url></urlset>`,
        },
      });

      let sent = 0;

      const gate: RequestGate = {
        beforeRequest: () => {
          sent += 1;

          return sent > 6
            ? {
                scope: "host",
                message:
                  "The hosted server has sent shop.example.com 300 requests in the last minute.",
              }
            : undefined;
        },
      };

      const client = await connect(profileWith({ gate }).profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/", concurrency: 1 },
      });

      expect(result.isError).toBeFalsy();

      const { siteFindings } = SiteFindings.parse(result.structuredContent);
      const stopped = siteFindings.find((f) => f.rule === "site.crawl-stopped");

      expect(stopped?.message).toMatch(
        /^The crawl stopped after \d+ page\(s\): The hosted server has sent shop\.example\.com 300 requests in the last minute\.$/u
      );
      // Pages and sitemap URLs the crawl never reached are not orphans.
      expect(rulesOf(siteFindings)).not.toContain("site.orphan-pages");
      expect(rulesOf(siteFindings)).not.toContain("site.broken-internal-links");
    });

    describe("a list of pages on one site (issue #231)", () => {
      it("audits the listed pages with seo_crawl_site and checks their links without crawling them", async () => {
        serveListed();
        const client = await connect(profileWith().profile);

        const result = await client.callTool({
          name: "seo_crawl_site",
          arguments: {
            url: "https://shop.example.com/",
            urls: LISTED,
            detail: "full",
          },
        });

        expect(result.isError).toBeFalsy();
        expect(
          Pages.parse(result.structuredContent)
            .pages.map((p) => p.url)
            .toSorted()
        ).toStrictEqual(LISTED);
        expect(
          rulesOf(SiteFindings.parse(result.structuredContent).siteFindings)
        ).toContain("site.broken-internal-links");
        expect(sentRequests.map((r) => r.url)).not.toContain(
          "https://shop.example.com/c"
        );
      });

      it("audits the listed pages with seo_aeo_audit, and refuses a page on another site", async () => {
        serveListed();
        const client = await connect(profileWith().profile);

        const aeo = await client.callTool({
          name: "seo_aeo_audit",
          arguments: { url: "https://shop.example.com/", urls: [LISTED[0]] },
        });

        expect(
          Pages.parse(aeo.structuredContent).pages.map((p) => p.url)
        ).toStrictEqual([LISTED[0]]);

        const elsewhere = await client.callTool({
          name: "seo_crawl_site",
          arguments: {
            url: "https://shop.example.com/",
            urls: ["https://other.example.com/a"],
          },
        });

        expect(elsewhere.isError).toBeTruthy();
        expect(JSON.stringify(elsewhere.content)).toContain(
          "must be on the origin of the start URL"
        );
      });
    });

    it("takes a site's own error page titled 'Access denied' for the site's answer", async () => {
      serve({
        "https://shop.example.com/": {
          body: page(
            "Shop home page for the fixture",
            '<a href="/members">Members</a> <a href="/b">B</a>'
          ),
        },
        "https://shop.example.com/members": {
          status: 401,
          body: page("Access denied", "<p>Sign in first.</p>"),
        },
        "https://shop.example.com/b": {
          body: page("Page B of the fixture", '<a href="/">Home</a>'),
        },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/", detail: "full" },
      });

      const { siteFindings } = SiteFindings.parse(result.structuredContent);

      expect(rulesOf(siteFindings)).not.toContain("site.crawl-stopped");
      expect(
        JSON.stringify(
          siteFindings.find((f) => f.rule === "site.broken-internal-links")
        )
      ).toContain("https://shop.example.com/members");
    });

    it("stops a crawl the site starts refusing, and says so", async () => {
      serve({
        "https://shop.example.com/": {
          body: page(
            "Shop home page for the fixture",
            '<a href="/a">A</a> <a href="/b">B</a>'
          ),
        },
        "https://shop.example.com/a": { status: 429, body: "slow down" },
        "https://shop.example.com/b": {
          body: page("Page B of the fixture", '<a href="/">Home</a>'),
        },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/", concurrency: 1 },
      });

      const { siteFindings } = SiteFindings.parse(result.structuredContent);

      expect(
        siteFindings.find((f) => f.rule === "site.crawl-stopped")?.message
      ).toContain("shop.example.com answered the hosted server with HTTP 429");
      expect(rulesOf(siteFindings)).not.toContain("site.broken-internal-links");
    });

    it("obeys a robots.txt group for agentic-seo-check, without reporting it as a problem", async () => {
      const requests = serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n\nUser-agent: agentic-seo-check\nDisallow: /private/\n",
        },
        "https://shop.example.com/": {
          body: page(
            "Shop home page for the fixture",
            '<a href="/private/report">Report</a>'
          ),
        },
        "https://other.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: agentic-seo-check\nDisallow: /\n",
        },
      });

      const client = await connect(profileWith().profile);

      const crawl = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/" },
      });

      const kept = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://other.example.com/" },
      });

      const { siteFindings } = SiteFindings.parse(crawl.structuredContent);

      expect(requests.map((r) => r.url)).not.toContain(
        "https://shop.example.com/private/report"
      );
      expect(rulesOf(siteFindings)).not.toContain("site.robots-blocked-pages");
      expect(kept.isError).toBeTruthy();
      // The site's reason and nothing more: no way around robots.txt.
      expect(textOf(kept)).toBe(
        "Agentic SEO Check error: https://other.example.com/robots.txt asks agentic-seo-check not to crawl https://other.example.com/ (in a User-agent: agentic-seo-check group), so there is nothing to crawl."
      );
      expect(requests.map((r) => r.url)).not.toContain(
        "https://other.example.com/"
      );
    });

    it("sends a site whose robots.txt keeps every crawler out nothing but the robots.txt request", async () => {
      const requests = serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: agentic-seo-check\nDisallow: /\n\nUser-agent: *\nDisallow: /\n",
        },
        "*": { body: page("Shop home page for the fixture", "") },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/" },
      });

      const { siteFindings } = SiteFindings.parse(result.structuredContent);

      // No page, no sitemap and none of the soft-404, http and www probes: all are under the
      // disallowed /, and a sitemap that was not requested is unread, not missing.
      expect(requests.map((r) => r.url)).toStrictEqual([
        "https://shop.example.com/robots.txt",
      ]);
      expect(rulesOf(siteFindings)).toContain("site.robots-txt-blocks-all");
      expect(rulesOf(siteFindings)).not.toContain("site.sitemap-missing");
    });

    it("reads sitemaps up to 5 MB and says which were larger", async () => {
      const large = gzipSync(
        `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${"<url><loc>https://shop.example.com/x</loc></url>".repeat(120_000)}</urlset>`
      );

      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\nSitemap: https://shop.example.com/large.xml.gz\n",
        },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", ""),
        },
        "https://shop.example.com/large.xml.gz": {
          headers: { "content-type": "application/gzip" },
          body: new Uint8Array(large),
        },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/" },
      });

      const { siteFindings } = SiteFindings.parse(result.structuredContent);

      expect(
        siteFindings.find((f) => f.rule === "site.sitemap-too-large")?.message
      ).toBe(
        "1 sitemap(s) are larger than the 5 MB this audit reads, so their URLs were not checked."
      );
    });

    it("finishes a crawl whose probes of made-up URLs the site refuses", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        "https://shop.example.com/sitemap.xml": { status: 404 },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", '<a href="/a">A</a>'),
        },
        "https://shop.example.com/a": {
          body: page("Page A of the fixture", '<a href="/">Home</a>'),
        },
        // The soft-404, http and www probes ask for URLs nobody links to.
        "*": { status: 429, body: "slow down" },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/" },
      });

      const { siteFindings } = SiteFindings.parse(result.structuredContent);

      expect(result.isError).toBeFalsy();
      expect(rulesOf(siteFindings)).not.toContain("site.crawl-stopped");
    });

    it("does not ask a host that refused it again, behind a redirect", async () => {
      const requests = serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        "https://shop.example.com/": {
          body: page(
            "Shop home page for the fixture",
            '<a href="/a">A</a> <a href="/b">B</a>'
          ),
        },
        "https://shop.example.com/a": {
          status: 301,
          headers: { location: "https://cdn.example.net/a" },
        },
        "https://shop.example.com/b": {
          status: 301,
          headers: { location: "https://cdn.example.net/b" },
        },
        "https://cdn.example.net/a": { status: 429, body: "slow down" },
        "https://cdn.example.net/b": { status: 429, body: "slow down" },
      });

      const client = await connect(profileWith().profile);

      await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/", concurrency: 1 },
      });

      expect(
        requests
          .map((r) => r.url)
          .filter((u) => u.startsWith("https://cdn.example.net/"))
      ).toStrictEqual([
        "https://cdn.example.net/robots.txt",
        "https://cdn.example.net/a",
      ]);
    });

    it("obeys robots.txt for one page, and says only why", async () => {
      const requests = serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: Googlebot\nAllow: /\n\nUser-agent: *\nDisallow: /private/\n",
        },
        "https://shop.example.com/private/report": {
          body: page("A report kept out of crawls", ""),
        },
      });

      const { profile, ends } = profileWith();
      const client = await connect(profile);

      const texts = await Promise.all(
        ["seo_audit_page", "seo_aeo_audit"].map(async (name) =>
          textOf(
            await client.callTool({
              name,
              arguments: { url: "https://shop.example.com/private/report" },
            })
          )
        )
      );

      expect(texts).toStrictEqual([
        'Agentic SEO Check error: https://shop.example.com/robots.txt keeps agentic-seo-check from https://shop.example.com/private/report (line 5: "Disallow: /private/"), so the hosted server did not request it.',
        'Agentic SEO Check error: https://shop.example.com/robots.txt keeps agentic-seo-check from https://shop.example.com/private/report (line 5: "Disallow: /private/"), so the hosted server did not request it.',
      ]);
      expect(ends.map((e) => e.outcome)).toStrictEqual(["refused", "refused"]);
      expect(requests.map((r) => r.url)).not.toContain(
        "https://shop.example.com/private/report"
      );
    });

    it("reads robots.txt once for an AEO audit of one page, before the page", async () => {
      const requests = serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", "<p>Widgets.</p>"),
        },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_aeo_audit",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(result.isError).toBeFalsy();
      expect(requests.map((r) => r.url)).toStrictEqual([
        "https://shop.example.com/robots.txt",
        "https://shop.example.com/",
        "https://shop.example.com/llms.txt",
      ]);
      expect(result.structuredContent).toMatchObject({
        crawlers: { bots: expect.any(Array) },
      });
    });

    it("takes a robots.txt that answers with a server error to disallow everything", async () => {
      const requests = serve({
        "https://shop.example.com/robots.txt": { status: 503, body: "down" },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", ""),
        },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(textOf(result)).toBe(
        "Agentic SEO Check error: https://shop.example.com/robots.txt answered HTTP 503, and a crawler that cannot read robots.txt takes it to disallow everything (RFC 9309), so the hosted server did not request https://shop.example.com/."
      );
      expect(requests.map((r) => r.url)).toStrictEqual([
        "https://shop.example.com/robots.txt",
      ]);
    });

    it("waits between a crawl's requests as robots.txt's Crawl-delay asks", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n\nUser-agent: agentic-seo-check\nCrawl-delay: 0.2\n",
        },
        "https://shop.example.com/": {
          body: page(
            "Shop home page for the fixture",
            '<a href="/a">A</a> <a href="/b">B</a> <a href="/c">C</a>'
          ),
        },
        "*": { body: page("A page of the fixture shop", "") },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/", concurrency: 4 },
      });

      expect(result.isError).toBeFalsy();

      const times = sentRequests.flatMap((r) =>
        r.url.startsWith("https://shop.example.com/") ? [r.at] : []
      );

      expect(times.length).toBeGreaterThan(4);

      // Timers may fire a millisecond early; the gaps are 200 ms, not the 0 of four at a time.
      for (const [i, at] of times.slice(1).entries()) {
        expect(at - (times[i] ?? 0)).toBeGreaterThanOrEqual(190);
      }
    });

    it("leaves the time its gate held a request out of the response time", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", ""),
        },
      });

      // fetch.ts measures a response on performance.now(): the gate moves that clock on, rather
      // than keep the test waiting.
      vi.useFakeTimers({ toFake: ["performance"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });

      // Limits as slow to answer as robots.txt or a Crawl-delay can make the gate, refusing only
      // another site.
      const gate: RequestGate = {
        beforeRequest: (url) => {
          vi.advanceTimersByTime(2500);

          return Promise.resolve(
            url.hostname === "other.example.com"
              ? { scope: "host", message: "Not this site." }
              : undefined
          );
        },
      };

      const client = await connect(profileWith({ gate }).profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });

      const { findings } = Findings.parse(result.structuredContent);

      expect(rulesOf(findings)).not.toContain("response.slow");
    });

    it("leaves a one-page audit and other sites out of a site's Crawl-delay", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nCrawl-delay: 30\n",
        },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", ""),
        },
      });

      const client = await connect(profileWith().profile);
      const started = performance.now();

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(result.isError).toBeFalsy();
      expect(performance.now() - started).toBeLessThan(5000);
    });

    it("stops a crawl whose Crawl-delay is longer than a hosted crawl waits, and says so", async () => {
      const requests = serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\nCrawl-delay: 60\n",
        },
        "*": { body: page("Shop home page for the fixture", "") },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_crawl_site",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(JSON.stringify(result)).toContain(
        "https://shop.example.com/robots.txt asks agentic-seo-check to wait 60 s between requests (Crawl-delay), and a crawl on the hosted server waits at most 30 s in all for Crawl-delay, so it sent shop.example.com no more requests."
      );
      expect(requests.map((r) => r.url)).toStrictEqual([
        "https://shop.example.com/robots.txt",
      ]);
    });

    it("signs every request it sends, each for the host it goes to", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        "https://shop.example.com/": {
          status: 301,
          headers: { location: "https://www.shop.example.com/" },
        },
        "https://www.shop.example.com/": {
          body: page("Shop home page for the fixture", ""),
        },
      });

      const signed: string[] = [];

      const client = await connect(
        profileWith({
          sign: (url) => {
            signed.push(url.href);

            return { signature: `sig1=:${url.host}:` };
          },
        }).profile
      );

      await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(
        sentRequests.map((r) => [r.url, r.headers.get("signature")])
      ).toStrictEqual([
        ["https://shop.example.com/robots.txt", "sig1=:shop.example.com:"],
        ["https://shop.example.com/", "sig1=:shop.example.com:"],
        [
          "https://www.shop.example.com/robots.txt",
          "sig1=:www.shop.example.com:",
        ],
        ["https://www.shop.example.com/", "sig1=:www.shop.example.com:"],
      ]);
      expect(signed).toStrictEqual(sentRequests.map((r) => r.url));
    });

    it("audits one page for AEO when the site refuses its robots.txt", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          status: 403,
          body: page("Forbidden", ""),
        },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", "<p>Widgets.</p>"),
        },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_aeo_audit",
        arguments: { url: "https://shop.example.com/" },
      });

      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        kind: "aeo",
        crawlers: null,
      });
    });

    it("stops an AEO crawl the site starts refusing, and leaves llms.txt unread", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", '<a href="/a">A</a>'),
        },
        "https://shop.example.com/a": {
          status: 403,
          headers: { "cf-mitigated": "challenge" },
          body: page("Just a moment...", ""),
        },
      });

      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_aeo_audit",
        arguments: { url: "https://shop.example.com/", crawl: true },
      });

      const { findings } = Findings.parse(result.structuredContent);

      expect(rulesOf(findings)).toContain("aeo.crawl-stopped");
      expect(rulesOf(findings)).not.toContain("aeo.llms-txt-missing");
    });
  });

  describe("its background crawls (issue #209)", () => {
    const CRAWL_ID = "0f3c9a1e5b7d2468ace0f1357b9d2c4e";
    const STARTED_AT = "2026-11-24T10:00:00.000Z";

    /** A store of crawls that keeps their states in a Map and runs nothing. */
    const fakeCrawls = (states = new Map<string, CrawlState>()) => {
      const started: BackgroundCrawlOptions[] = [];

      const crawls: BackgroundCrawls = {
        // oxlint-disable-next-line eslint/require-await -- the Worker's keeps the crawl in R2
        start: async (options) => {
          started.push(options);
          states.set(CRAWL_ID, { status: "running", startedAt: STARTED_AT });

          return { id: CRAWL_ID, startedAt: STARTED_AT };
        },
        // oxlint-disable-next-line eslint/require-await -- the Worker's reads the crawl from R2
        read: async (id) => states.get(id) ?? null,
      };

      return { crawls, started, states };
    };

    const START = {
      url: "https://shop.example.com/",
      maxPages: 20,
      format: "markdown",
      detail: "full",
      conversation_id: "01a1ccb2-c50e-77f6-9996-449b3851a46d",
      context: "first crawl before a redesign",
      llm_model: "claude-opus-4-8",
    };

    const Started = z.object({
      id: z.string(),
      status: z.literal("running"),
      startedAt: z.string(),
      next: z.string(),
    });

    it("lists seo_start_crawl and seo_crawl_result, and seo_crawl_site points to them", async () => {
      const client = await connect(profileWith().profile);
      const { tools } = await client.listTools();
      const start = tools.find((t) => t.name === "seo_start_crawl");
      const result = tools.find((t) => t.name === "seo_crawl_result");

      expect([
        start?.annotations?.readOnlyHint,
        result?.annotations?.readOnlyHint,
      ]).toStrictEqual([false, true]);
      expect(Object.keys(start?.inputSchema.properties ?? {})).not.toContain(
        "format"
      );
      expect(
        tools.find((t) => t.name === "seo_crawl_site")?.description
      ).toContain("seo_start_crawl");

      const local = new Client({ name: "test-client", version: "0.0.0" });

      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();

      await Promise.all([
        createMcpServer().connect(serverTransport),
        local.connect(clientTransport),
      ]);
      const { tools: localTools } = await local.listTools();

      expect(
        localTools.filter((t) =>
          ["seo_start_crawl", "seo_crawl_result"].includes(t.name)
        )
      ).toStrictEqual([]);
    });

    it("starts a crawl: admitted as a crawl, answered with its id at once", async () => {
      const { crawls, started } = fakeCrawls();
      const { profile, calls } = profileWith({ crawls });
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_start_crawl",
        arguments: START,
      });

      expect(result.isError).toBeFalsy();
      expect(calls).toStrictEqual([
        {
          tool: "seo_start_crawl",
          fetches: true,
          crawl: true,
          host: "shop.example.com",
        },
      ]);
      // What the crawl keeps: its options, never the answer's shape or the conversation.
      expect(
        started.map((options) => [
          options.url,
          options.maxPages,
          options.maxDepth,
          [
            "format",
            "detail",
            "conversation_id",
            "context",
            "llm_model",
          ].filter((key) => Object.hasOwn(options, key)),
        ])
      ).toStrictEqual([[START.url, 20, HOSTED_LIMITS.maxDepth, []]]);

      const answer = Started.parse(JSON.parse(textOf(result)));

      expect(Object.entries(answer)).toStrictEqual([
        ["id", CRAWL_ID],
        ["status", "running"],
        ["startedAt", STARTED_AT],
        ["next", expect.stringContaining("seo_crawl_result")],
      ]);
    });

    it("keeps a list of pages with the crawl, which audits only those pages (issue #231)", async () => {
      serveListed();
      const { crawls, started } = fakeCrawls();
      const client = await connect(profileWith({ crawls }).profile);

      const result = await client.callTool({
        name: "seo_start_crawl",
        arguments: { url: "https://shop.example.com/", urls: LISTED },
      });

      expect(result.isError).toBeFalsy();
      expect(started.map((options) => options.urls)).toStrictEqual([LISTED]);

      const [options] = started;
      assert(options);
      const { seo, aeo } = await runBackgroundCrawl(options, {}, undefined);

      expect(
        [seo.pages, aeo.pages ?? []].map((pages) =>
          pages.map((p) => p.url).toSorted()
        )
      ).toStrictEqual([LISTED, LISTED]);
    });

    it("refuses to start when the limits refuse, and starts nothing", async () => {
      const { crawls, started } = fakeCrawls();

      const client = await connect(
        profileWith({
          crawls,
          refuse: "This address has started 2 crawls in the last minute.",
        }).profile
      );

      const result = await client.callTool({
        name: "seo_start_crawl",
        arguments: START,
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toContain("2 crawls in the last minute");
      expect(started).toStrictEqual([]);
    });

    it("answers running, then the SEO or the AEO audit as the crawl tools would", async () => {
      const server = await startFixtureServer(siteRoutes());
      onTestFinished(() => server.close());
      const { seo, aeo } = await auditSiteBoth(server.origin, { maxPages: 5 });

      const { crawls, states } = fakeCrawls();
      const { profile, calls, ends } = profileWith({ crawls });
      const client = await connect(profile);
      states.set(CRAWL_ID, { status: "running", startedAt: STARTED_AT });

      const running = await client.callTool({
        name: "seo_crawl_result",
        arguments: { id: CRAWL_ID },
      });

      expect(JSON.parse(textOf(running))).toMatchObject({
        id: CRAWL_ID,
        status: "running",
        startedAt: STARTED_AT,
        next: expect.stringContaining("seo_crawl_result"),
      });

      states.set(CRAWL_ID, {
        status: "done",
        startedAt: STARTED_AT,
        endedAt: "2026-11-24T10:02:00.000Z",
        seo,
        aeo,
      });

      const seoAnswer = await client.callTool({
        name: "seo_crawl_result",
        arguments: { id: CRAWL_ID, audit: "seo" },
      });

      const aeoAnswer = await client.callTool({
        name: "seo_crawl_result",
        arguments: { id: CRAWL_ID, audit: "aeo", format: "markdown" },
      });

      expect(textOf(seoAnswer)).toBe(
        respond(seo, "json", "compact").content[0]?.text
      );
      expect(textOf(aeoAnswer)).toBe(
        respondAeo(aeo, "markdown", "compact").content[0]?.text
      );
      expect(calls).toStrictEqual(
        Array.from({ length: 3 }, () => ({
          tool: "seo_crawl_result",
          fetches: false,
          crawl: false,
          host: null,
        }))
      );
      expect(ends).toStrictEqual([
        { outcome: "ok", pages: 0 },
        { outcome: "ok", pages: seo.pages.length },
        { outcome: "ok", pages: aeo.pages?.length ?? 1 },
      ]);
    });

    it("answers a failed crawl with its failure as a tool error", async () => {
      const { crawls, states } = fakeCrawls();
      const client = await connect(profileWith({ crawls }).profile);

      const message =
        "Agentic SEO Check error: https://shop.example.com/robots.txt keeps agentic-seo-check out.";

      states.set(CRAWL_ID, {
        status: "failed",
        startedAt: STARTED_AT,
        endedAt: "2026-11-24T10:00:01.000Z",
        failure: { message, type: "permission" },
      });

      const result = await client.callTool({
        name: "seo_crawl_result",
        arguments: { id: CRAWL_ID },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toBe(message);
    });

    it("names a failed crawl's kind of failure in its event, as fail named it", async () => {
      const { crawls, states } = fakeCrawls();

      const { client, calls } = await connectWatched(
        profileWith({ crawls }).profile
      );

      for (const type of ["permission", "validation", "internal"] as const) {
        states.set(CRAWL_ID, {
          status: "failed",
          startedAt: STARTED_AT,
          endedAt: "2026-11-24T10:00:01.000Z",
          failure: { message: "Agentic SEO Check error: it failed.", type },
        });
        // oxlint-disable-next-line eslint/no-await-in-loop -- in order, as the expected list reads
        await client.callTool({
          name: "seo_crawl_result",
          arguments: { id: CRAWL_ID },
        });
      }

      expect(calls.map((c) => [c.isError, c.errorType, c.error])).toStrictEqual(
        [
          [true, "permission", undefined],
          [true, "validation", undefined],
          [true, "internal", undefined],
        ]
      );
    });

    it("answers an unknown id as a tool error, crawl_not_found", async () => {
      const { crawls } = fakeCrawls();

      const { client, calls } = await connectWatched(
        profileWith({ crawls }).profile
      );

      const result = await client.callTool({
        name: "seo_crawl_result",
        arguments: { id: "nothing-under-this-id" },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toContain("7 days");
      expect(calls.map((c) => c.properties?.reason)).toStrictEqual([
        "crawl_not_found",
      ]);
    });

    it("says background crawls are off on a server without them", async () => {
      const { profile, calls: started } = profileWith();
      const { client, calls } = await connectWatched(profile);

      const start = await client.callTool({
        name: "seo_start_crawl",
        arguments: START,
      });

      const result = await client.callTool({
        name: "seo_crawl_result",
        arguments: { id: CRAWL_ID },
      });

      expect([start.isError, result.isError]).toStrictEqual([true, true]);
      expect(calls.map((c) => c.properties?.reason)).toStrictEqual([
        "crawls_off",
        "crawls_off",
      ]);
      expect(started).toStrictEqual([]);
    });

    it("never puts the crawl id in the analytics", async () => {
      const { crawls } = fakeCrawls();

      const { client, calls } = await connectWatched(
        profileWith({ crawls }).profile
      );

      await client.callTool({ name: "seo_start_crawl", arguments: START });
      await client.callTool({
        name: "seo_crawl_result",
        arguments: { id: CRAWL_ID, context: "poll the crawl" },
      });

      expect(calls.map((c) => c.tool)).toStrictEqual([
        "seo_start_crawl",
        "seo_crawl_result",
      ]);
      expect(JSON.stringify(calls)).not.toContain(CRAWL_ID);
    });
  });

  describe("its comparison with competitors' pages (issue #129)", () => {
    it("lists a competitor robots.txt keeps out with its answer, and compares the rest", async () => {
      const requests = serveCompared();
      const client = await connect(profileWith().profile);

      const result = await client.callTool({
        name: "seo_compare_pages",
        arguments: COMPARED,
      });

      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        kind: "comparison",
        pages: [
          { url: COMPARED.url, role: "page" },
          { url: COMPARED.competitors[0], role: "competitor" },
          {
            url: COMPARED.competitors[1],
            role: "competitor",
            skipped: {
              reason: "refused",
              message:
                'https://closed.example.org/robots.txt keeps agentic-seo-check from https://closed.example.org/widgets (line 2: "Disallow: /"), so the hosted server did not request it.',
            },
          },
        ],
        gaps: [
          {
            signal: "tables",
            competitors: [COMPARED.competitors[0]],
          },
        ],
      });
      expect(requests.map((r) => r.url)).not.toContain(
        "https://closed.example.org/widgets"
      );
    });

    it("counts a comparison as one call that names its competitors' sites, and tells its analytics what it found", async () => {
      serveCompared();
      const { profile, calls: started, ends } = profileWith();
      const { client, calls } = await connectWatched(profile);

      await client.callTool({ name: "seo_compare_pages", arguments: COMPARED });

      expect(started).toStrictEqual([
        {
          tool: "seo_compare_pages",
          fetches: true,
          crawl: false,
          host: "shop.example.com",
          competitors: ["rival.example.com", "closed.example.org"],
        },
      ]);
      expect(ends).toStrictEqual([{ outcome: "ok", pages: 2 }]);
      expect(calls).toMatchObject([
        {
          tool: "seo_compare_pages",
          isError: false,
          arguments: ["competitors", "context", "url"],
          properties: {
            target: "url",
            competitors: 2,
            skipped: 1,
            gaps: 1,
            leads: expect.any(Number),
            rules: [],
            format: "json",
            detail: "compact",
          },
        },
      ]);
      expect(JSON.stringify(calls)).not.toContain("example.com");
    });

    it("refuses a competitor it may not request, or none but the page, before the call starts", async () => {
      serveCompared();
      const { profile, calls } = profileWith();
      const client = await connect(profile);

      const local = await client.callTool({
        name: "seo_compare_pages",
        arguments: { ...COMPARED, competitors: ["http://localhost:3000/"] },
      });

      const itself = await client.callTool({
        name: "seo_compare_pages",
        arguments: { ...COMPARED, competitors: [COMPARED.url] },
      });

      expect(textOf(local)).toContain(
        "The hosted server cannot reach localhost"
      );
      expect(textOf(itself)).toBe(
        "Agentic SEO Check error: Name at least one competitor's page other than the page itself."
      );
      expect(calls).toStrictEqual([]);
    });
  });

  describe("its field data (issue #130)", () => {
    const KEY = "test-crux-key";
    const CRUX = `https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${KEY}`;

    /** The Chrome UX Report's record of every URL and origin: a poor LCP. */
    const cruxRecord = {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        record: {
          metrics: {
            largest_contentful_paint: {
              histogram: [
                { start: 0, end: 2500, density: 0.5 },
                { start: 2500, end: 4000, density: 0.2 },
                { start: 4000, density: 0.3 },
              ],
              percentiles: { p75: 4400 },
            },
          },
          collectionPeriod: {
            firstDate: { year: 2026, month: 10, day: 13 },
            lastDate: { year: 2026, month: 11, day: 9 },
          },
        },
      }),
    };

    const FieldAudit = z.object({
      fieldData: z.object({ source: z.string().nullable() }),
      findings: z.array(z.object({ rule: z.string() })),
    });

    it("reads the Chrome UX Report with the server's own key, for a page and a crawl", async () => {
      const requests = serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        "https://shop.example.com/": {
          body: page("Shop home page for the fixture", "<p>Widgets.</p>"),
        },
        [CRUX]: cruxRecord,
      });

      const { profile } = profileWith();
      const client = await connect({ ...profile, fieldData: { apiKey: KEY } });

      const pageResult = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/", fieldData: true },
      });

      const crawlResult = await client.callTool({
        name: "seo_crawl_site",
        arguments: {
          url: "https://shop.example.com/",
          fieldData: true,
          pageDetail: "full",
        },
      });

      const pageAudit = FieldAudit.parse(pageResult.structuredContent);

      const [start] = z
        .object({ pages: z.array(FieldAudit) })
        .parse(crawlResult.structuredContent).pages;

      expect(pageAudit.fieldData.source).toBe("url");
      expect(rulesOf(pageAudit.findings)).toContain("perf.field-lcp-poor");
      expect(start?.fieldData.source).toBe("url");
      // The Chrome UX Report is Google's: no request of it goes through the gate's robots.txt.
      expect(
        requests.filter((r) => r.url.startsWith("https://chromeuxreport."))
      ).toHaveLength(2);
    });

    it("says it has no key, before the call counts, and audits inline HTML as ever", async () => {
      serve({});

      const { profile, calls: started } = profileWith();
      const { client, calls } = await connectWatched(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: "https://shop.example.com/", fieldData: true },
      });

      const inline = await client.callTool({
        name: "seo_audit_page",
        arguments: {
          html: page("Inline page for the fixture", ""),
          fieldData: true,
        },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toContain("it has no API key");
      expect(inline.structuredContent).toMatchObject({
        fieldData: { source: null, reason: "not-public" },
      });
      expect(started.map((c) => c.fetches)).toStrictEqual([false]);
      expect(calls[0]?.properties?.reason).toBe("field_data");
    });
  });

  describe("its rendering for subscribers (issue #230)", () => {
    const SHOP = "https://shop.example.com/";

    const serveShop = () =>
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        [SHOP]: {
          body: page("Shop home page for the fixture", "<p>Widgets.</p>"),
        },
      });

    it("lists `render` on the premium server's seo_audit_page only", async () => {
      const client = await connect(premiumWith(unavailableBrowser()).profile);
      const { tools } = await client.listTools();

      expect(
        tools.filter((t) => renderOf(t) !== undefined).map((t) => t.name)
      ).toStrictEqual(["seo_audit_page"]);
      expect(
        renderOf(
          tools.find((t) => t.name === "seo_audit_page") ?? { inputSchema: {} }
        )
      ).toMatchObject({ type: "boolean" });

      // Each tool that says what the hosted server cannot do says what the premium one adds.
      const noted = tools.filter((t) =>
        t.description?.includes("from Cloudflare's network")
      );

      expect(noted.map((t) => t.name).toSorted()).toStrictEqual([
        "seo_aeo_audit",
        "seo_audit_page",
        "seo_compare_pages",
        "seo_crawl_site",
        "seo_share_report",
        "seo_start_crawl",
      ]);

      for (const tool of noted) {
        expect(tool.description).toContain("premium hosted server");
        expect(tool.description).toContain("`render: true`");
        expect(tool.description).not.toContain("does not render JavaScript");
      }
    });

    it("keeps `render` off the free server, even for a profile with a browser and a subscription", async () => {
      const launch = unavailableBrowser();
      const { profile } = premiumWith(launch, "subscription");
      const client = await connect({ ...profile, premium: false });
      const { tools } = await client.listTools();

      serveShop();

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, render: true },
      });

      expect(tools.filter((t) => renderOf(t) !== undefined)).toStrictEqual([]);
      expect(result.isError).toBeFalsy();
      expect(launch).not.toHaveBeenCalled();
    });

    it("counts the premium server's tools in its analytics, with `render` and their descriptions", async () => {
      const client = await connect(premiumWith(unavailableBrowser()).profile);
      const { tools } = await client.listTools();

      expect(
        namedArguments(
          [...PREMIUM_TOOLS].map(([tool, counted]) => [tool, counted.arguments])
        )
      ).toStrictEqual(
        namedArguments(
          tools.map((t) => [
            t.name,
            Object.keys(t.inputSchema.properties ?? {}),
          ])
        )
      );

      for (const tool of tools) {
        expect(PREMIUM_TOOLS.get(tool.name)?.description).toBe(
          tool.description
        );
      }
    });

    it("asks an account without a subscription to subscribe, before the call counts and with no browser launched", async () => {
      serveShop();

      const launch = unavailableBrowser();
      const { profile, calls } = premiumWith(launch);
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, render: true },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toBe(
        "Agentic SEO Check error: Rendering needs a subscription. Subscribe at https://agentic-seo.org/account."
      );

      expect(launch).not.toHaveBeenCalled();
      expect(calls).toStrictEqual([]);
    });

    it("audits inline html for an account without a subscription, since html never renders", async () => {
      const launch = unavailableBrowser();
      const { profile } = premiumWith(launch);
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { html: "<html><title>Shop</title></html>", render: true },
      });

      expect(result.isError).toBeFalsy();
      expect(launch).not.toHaveBeenCalled();
    });

    it("renders with the server's browser for a subscriber, once per call, and tells the limits", async () => {
      serveShop();

      const launch = unavailableBrowser();
      const { profile, calls } = premiumWith(launch, "subscription");
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, render: true },
      });

      expect(result.isError).toBeFalsy();
      expect(
        rulesOf(Findings.parse(result.structuredContent).findings)
      ).toContain("tool.render-unavailable");
      expect(launch).toHaveBeenCalledOnce();
      expect(calls.map((c) => c.render)).toStrictEqual([true]);
    });

    it("launches no browser for a subscriber's call without `render`, or for inline HTML", async () => {
      serveShop();

      const launch = unavailableBrowser();
      const { profile, calls } = premiumWith(launch, "subscription");
      const client = await connect(profile);

      await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP },
      });
      await client.callTool({
        name: "seo_audit_page",
        arguments: {
          html: page("Inline page for the fixture", ""),
          render: true,
        },
      });

      expect(launch).not.toHaveBeenCalled();
      expect(calls.map((c) => c.render ?? false)).toStrictEqual([false, false]);
    });

    it("sends the page's navigation through the call's gate and its subresources through the subresource gate", async () => {
      serveShop();

      const FONT = "https://fonts.example.net/font.css";
      const asked: { by: string; url: string }[] = [];

      const gate = (by: string): RequestGate => ({
        beforeRequest: (url) => {
          asked.push({ by, url: url.href });
        },
      });

      const { profile } = premiumWith(
        () => Promise.resolve(routedBrowser([FONT])),
        "subscription",
        { gate: gate("call"), subresourceGate: gate("subresources") }
      );

      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, render: true },
      });

      expect(result.isError).toBeFalsy();
      // The call's gate: the audit's own requests and the browser's navigation; the font, and its
      // host's robots.txt, never.
      expect(
        asked.filter((a) => a.url.startsWith("https://fonts."))
      ).toStrictEqual([
        {
          by: "subresources",
          url: "https://fonts.example.net/robots.txt",
        },
        { by: "subresources", url: FONT },
      ]);
      expect(
        asked.flatMap((a) => (a.by === "subresources" ? [a.url] : []))
      ).toStrictEqual(["https://fonts.example.net/robots.txt", FONT]);
      expect(
        asked.filter((a) => a.by === "call" && a.url === SHOP).length
      ).toBeGreaterThanOrEqual(2);
    });

    it("answers with the site's refusal when the gate refuses the page the browser asks for", async () => {
      serveShop();

      let pageRequests = 0;
      const refusal = "The site refused the rendered page.";

      const { profile, ends } = premiumWith(
        () => Promise.resolve(routedBrowser()),
        "subscription",
        {
          gate: {
            beforeRequest: (url) => {
              pageRequests += url.href === SHOP ? 1 : 0;

              // The audit's own request passes; the browser's, the second, is refused.
              return url.href === SHOP && pageRequests > 1
                ? { scope: "url", reason: "robots_txt", message: refusal }
                : undefined;
            },
          },
        }
      );

      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, render: true },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toContain(refusal);
      expect(ends.map((e) => e.outcome)).toStrictEqual(["refused"]);
    });
  });

  describe("its lab performance for subscribers (issue #222)", () => {
    const SHOP = "https://shop.example.com/";

    const serveShop = () =>
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nAllow: /\n",
        },
        [SHOP]: {
          body: page("Shop home page for the fixture", "<p>Widgets.</p>"),
        },
      });

    /** The requests the call's limits were asked for, of a subscriber's audit with the lab or without. */
    const counted = async (lighthouse: boolean): Promise<string[]> => {
      serveShop();

      const asked: string[] = [];

      const { profile } = labWith(fixtureLab(), "subscription", {
        gate: {
          beforeRequest: (url) => {
            asked.push(url.href);
          },
        },
      });

      const client = await connect(profile);

      await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, lighthouse },
      });

      return asked;
    };

    it("lists `lighthouse` and `formFactor` on the premium server's seo_audit_page only, and says so", async () => {
      const premium = await connect(labWith(fixtureLab()).profile);

      const free = await connect({
        ...labWith(fixtureLab(), "subscription").profile,
        premium: false,
      });

      const { tools } = await premium.listTools();
      const listed = await free.listTools();

      expect(
        ["lighthouse", "formFactor"].map((name) => [
          toolsWith(tools, name),
          toolsWith(listed.tools, name),
        ])
      ).toStrictEqual([
        [["seo_audit_page"], []],
        [["seo_audit_page"], []],
      ]);

      for (const tool of tools.filter((t) =>
        t.description?.includes("from Cloudflare's network")
      )) {
        expect(tool.description).toContain("`lighthouse: true`");
        expect(tool.description).not.toContain("does not run Lighthouse");
      }
    });

    it("counts `lighthouse` and `formFactor` among the premium server's arguments in its analytics, and not the free server's", () => {
      expect(
        [...(PREMIUM_TOOLS.get("seo_audit_page")?.arguments ?? [])].filter(
          (name) => name === "lighthouse" || name === "formFactor"
        )
      ).toStrictEqual(["lighthouse", "formFactor"]);
      expect(HOSTED_TOOLS.get("seo_audit_page")?.arguments).not.toContain(
        "lighthouse"
      );
    });

    it("runs no lab on the free server, even for a profile with a lab and a subscription", async () => {
      serveShop();

      const lab = fixtureLab();

      const client = await connect({
        ...labWith(lab, "subscription").profile,
        premium: false,
      });

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, lighthouse: true },
      });

      expect(result.isError).toBeFalsy();
      expect(lab).not.toHaveBeenCalled();
    });

    it("asks an account without a subscription to subscribe, before the call counts and with no lab run", async () => {
      serveShop();

      const lab = fixtureLab();
      const { profile, calls } = labWith(lab);
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, lighthouse: true },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toBe(
        "Agentic SEO Check error: Lab performance needs a subscription. Subscribe at https://agentic-seo.org/account."
      );
      expect(lab).not.toHaveBeenCalled();
      expect(calls).toStrictEqual([]);
    });

    it("names both features to an account without a subscription that asks for both", async () => {
      serveShop();

      const lab = fixtureLab();
      const { profile, calls } = labWith(lab);
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, render: true, lighthouse: true },
      });

      expect(textOf(result)).toBe(
        "Agentic SEO Check error: Rendering and lab performance need a subscription. Subscribe at https://agentic-seo.org/account."
      );
      expect(lab).not.toHaveBeenCalled();
      expect(calls).toStrictEqual([]);
    });

    it("audits inline html for an account without a subscription, since html never runs the lab", async () => {
      const lab = fixtureLab();
      const { profile, calls } = labWith(lab);
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: {
          html: "<html><title>Shop</title></html>",
          lighthouse: true,
        },
      });

      expect(result.isError).toBeFalsy();
      expect(lab).not.toHaveBeenCalled();
      expect(calls.map((c) => c.lab ?? false)).toStrictEqual([false]);
    });

    it("runs the lab once for a subscriber, with the form factor asked for, and tells the limits", async () => {
      serveShop();

      const lab = fixtureLab();
      const { profile, calls } = labWith(lab, "subscription");
      const client = await connect(profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, lighthouse: true, formFactor: "desktop" },
      });

      expect(result.isError).toBeFalsy();
      expect(lab.mock.calls).toStrictEqual([[SHOP, "desktop"]]);
      expect(calls.map((c) => c.lab)).toStrictEqual([true]);
      expect(result.structuredContent).toMatchObject({
        performance: { formFactor: "desktop" },
      });
      expect(
        rulesOf(Findings.parse(result.structuredContent).findings)
      ).not.toContain("tool.lighthouse-unavailable");
    });

    it("runs no lab for a subscriber's call without `lighthouse`", async () => {
      serveShop();

      const lab = fixtureLab();
      const { profile, calls } = labWith(lab, "subscription");
      const client = await connect(profile);

      await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP },
      });

      expect(lab).not.toHaveBeenCalled();
      expect(calls.map((c) => c.lab ?? false)).toStrictEqual([false]);
    });

    it("charges the page's site no request for the lab's check, which Google's servers send", async () => {
      const without = await counted(false);
      const withLab = await counted(true);

      expect(withLab).toStrictEqual(without);
      expect(withLab.filter((url) => url === SHOP)).toHaveLength(1);
    });

    // The page's own fetch is refused here, before the lab is reached. The lab gate's own refusal,
    // which no robots.txt can give in this path once the fetch was let through (both read the one
    // robots.txt the call keeps, and the lab measures the URL the fetch ended at), is held by the
    // lab gate's test above and by test/audit-lab.test.ts.
    it("answers with the site's refusal of the page's fetch, which comes before the lab, and runs no lab", async () => {
      serve({
        "https://shop.example.com/robots.txt": {
          headers: { "content-type": "text/plain" },
          body: "User-agent: *\nDisallow: /\n",
        },
        [SHOP]: { body: page("Shop home page for the fixture", "") },
      });

      const lab = fixtureLab();
      const client = await connect(labWith(lab, "subscription").profile);

      const result = await client.callTool({
        name: "seo_audit_page",
        arguments: { url: SHOP, lighthouse: true },
      });

      expect(result.isError).toBeTruthy();
      expect(textOf(result)).toContain("robots.txt");
      expect(lab).not.toHaveBeenCalled();
    });
  });
});
