import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { assert, describe, expect, it, onTestFinished, vi } from "vitest";
import { z } from "zod";

import { REPOSITORY_URL, WEBSITE_URL } from "../src/brand.js";
import { createMcpServer, LOCAL_TOOLS } from "../src/mcp.js";
import { VERSION } from "../src/version.js";
import { startFixtureServer } from "./helpers/fixture-server.js";

const connect = async () => {
  const server = createMcpServer();
  const client = new Client({ name: "test-client", version: "0.0.0" });

  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  return { client, server };
};

/** The text of a tool result's first content block, which these tools always answer as text. */
const firstText = (result: Awaited<ReturnType<Client["callTool"]>>) => {
  const [first] = CallToolResultSchema.parse(result).content;
  assert(first?.type === "text", "the first content block is text");

  return first.text;
};

const PageAuditContent = z.object({
  kind: z.string(),
  findings: z.array(z.object({ rule: z.string(), severity: z.string() })),
  score: z.number(),
});

const RuleListContent = z.object({
  count: z.number(),
  rules: z.array(z.object({ id: z.string() })),
});

describe("MCP server", () => {
  it("names itself with its version, its maker and the RIVI mark", async () => {
    const { client } = await connect();
    const info = client.getServerVersion();

    expect(info).toMatchObject({
      name: "agentic-seo-check",
      title: "Agentic SEO Check by RIVI Software",
      version: VERSION,
      websiteUrl: "https://github.com/rivi-software/agentic-seo-check",
    });
    expect(info?.icons?.map((icon) => icon.theme)).toStrictEqual([
      "light",
      "dark",
    ]);
  });

  it("lists the SEO tools with annotations", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).toSorted();

    expect(names).toStrictEqual([
      "seo_aeo_audit",
      "seo_audit_directory",
      "seo_audit_page",
      "seo_compare_pages",
      "seo_crawl_site",
      "seo_lighthouse",
      "seo_list_rules",
      "seo_share_report",
    ]);
    // The analytics leave out a call to any tool not in LOCAL_TOOLS (issue #57).
    expect([...LOCAL_TOOLS].toSorted()).toStrictEqual(names);

    const page = tools.find((t) => t.name === "seo_audit_page");
    assert(page, "seo_audit_page is listed");

    expect(page.inputSchema).toMatchObject({ type: "object" });
    expect(JSON.stringify(page.inputSchema)).toContain('"render"');
  });

  it("names every tool in its annotations and links each audit to its docs", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    // Only the directory audit and the rule list stay on this machine.
    const local = new Set(["seo_audit_directory", "seo_list_rules"]);

    for (const tool of tools) {
      // Every tool reads but seo_share_report, which keeps a report on the website. Each sets all
      // four hints, as OpenAI's plugin guidelines ask.
      const reads = tool.name !== "seo_share_report";

      expect({ tool: tool.name, ...tool.annotations }).toStrictEqual({
        tool: tool.name,
        title: tool.title,
        readOnlyHint: reads,
        destructiveHint: false,
        idempotentHint: reads,
        openWorldHint: !local.has(tool.name),
      });
    }

    for (const tool of tools.filter((t) => t.name !== "seo_list_rules")) {
      expect(tool.description).toContain(`${REPOSITORY_URL}#mcp-server`);
      expect(tool.description).toContain(`${WEBSITE_URL}/rules`);
    }
  });

  it("audits inline HTML and returns structured content", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "seo_audit_page",
      arguments: {
        html: "<html><head><title>React App</title></head><body></body></html>",
        baseUrl: "https://a.test/",
        includeInfo: false,
      },
    });

    expect(result.isError).toBeFalsy();

    const structured = PageAuditContent.parse(result.structuredContent);

    expect(structured.kind).toBe("page");
    expect(structured.findings.map((f) => f.rule)).toContain("title.generic");
    expect(
      structured.findings.every((f) => f.severity !== "info")
    ).toBeTruthy();
    expect(JSON.parse(firstText(result)).score).toBe(structured.score);
  });

  it("returns markdown when asked", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "seo_audit_page",
      arguments: {
        html: "<html><head></head><body></body></html>",
        format: "markdown",
      },
    });

    expect(firstText(result)).toContain("# SEO audit");
  });

  it("returns markdown without the page's escape sequences", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "seo_audit_page",
      arguments: {
        html: "<html><head><title>Shop&#27;]0;PWNED&#7;&#27;[2J</title></head><body></body></html>",
        format: "markdown",
      },
    });

    const text = firstText(result);

    expect(text).toContain("Shop]0;PWNED[2J");
    expect(text).not.toContain("\u001B");
    expect(text).not.toContain("\u0007");
  });

  it("lists and filters rules", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "seo_list_rules",
      arguments: { rule: "title.missing" },
    });

    const structured = RuleListContent.parse(result.structuredContent);

    expect(structured.count).toBe(1);
    expect(structured.rules[0]?.id).toBe("title.missing");
  });

  it("runs an AEO audit of inline HTML", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "seo_aeo_audit",
      arguments: {
        html: '<html><head><meta name="robots" content="nosnippet"></head><body><div id="root"></div></body></html>',
        baseUrl: "https://a.test/page",
      },
    });

    expect(result.isError).toBeFalsy();

    const structured = PageAuditContent.parse(result.structuredContent);

    expect(structured.kind).toBe("aeo");
    expect(structured.findings.map((f) => f.rule)).toStrictEqual([
      "aeo.nosnippet",
      "aeo.text-needs-javascript",
    ]);
  });

  it("asks for exactly one AEO target", async () => {
    const { client } = await connect();

    const none = await client.callTool({
      name: "seo_aeo_audit",
      arguments: {},
    });

    const both = await client.callTool({
      name: "seo_aeo_audit",
      arguments: { html: "<p>x</p>", dir: "." },
    });

    expect(none.isError).toBeTruthy();
    expect(both.isError).toBeTruthy();
  });

  it("re-checks the rules a fix was for against the earlier finding ids", async () => {
    const { client } = await connect();
    const Ids = z.object({ findings: z.array(z.object({ id: z.string() })) });

    const first = await client.callTool({
      name: "seo_audit_page",
      arguments: {
        html: "<html><head><title>React App</title></head><body></body></html>",
        baseUrl: "https://a.test/",
      },
    });

    const baseline = Ids.parse(first.structuredContent).findings.map(
      (f) => f.id
    );

    const again = await client.callTool({
      name: "seo_audit_page",
      arguments: {
        html: "<html><head><title>Blue widgets for every workshop | Acme</title></head><body></body></html>",
        baseUrl: "https://a.test/",
        rules: ["title.generic"],
        baseline,
      },
    });

    expect(again.isError).toBeFalsy();
    expect(again.structuredContent).toMatchObject({
      baseline: {
        fixed: [{ rule: "title.generic" }],
        open: [],
        new: [],
        notChecked: baseline.length - 1,
      },
      findings: [],
    });
  });

  it("offers field data on the page, crawl and compare tools, and fails without a key (issue #130)", async () => {
    vi.stubEnv("CRUX_API_KEY", "");
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });

    const { client } = await connect();
    const { tools } = await client.listTools();

    const withFieldData = tools.flatMap((t) =>
      "fieldData" in (t.inputSchema.properties ?? {}) ? [t.name] : []
    );

    const result = await client.callTool({
      name: "seo_audit_page",
      arguments: { url: "https://www.example.com/", fieldData: true },
    });

    // Inline HTML needs no key: it has no URL to ask for, and the audit says so.
    const inline = await client.callTool({
      name: "seo_audit_page",
      arguments: { html: "<title>Inline page</title>", fieldData: true },
    });

    expect(withFieldData.toSorted()).toStrictEqual([
      "seo_audit_page",
      "seo_compare_pages",
      "seo_crawl_site",
    ]);
    expect(result.isError).toBeTruthy();
    expect(firstText(result)).toContain("CRUX_API_KEY");
    expect(inline.structuredContent).toMatchObject({
      fieldData: { source: null, reason: "not-public" },
    });
  });

  it("compares a page with competitors' pages, as JSON or Markdown (issue #129)", async () => {
    const server = await startFixtureServer({
      "/ours": { body: "<title>Ours</title><h1>Ours</h1><p>Short.</p>" },
      "/theirs": {
        body: "<title>Theirs</title><h1>Theirs</h1><table><tr><th>Size</th></tr><tr><td>M</td></tr></table>",
      },
    });

    onTestFinished(async () => {
      await server.close();
    });

    const { client } = await connect();
    const { tools } = await client.listTools();
    const compare = tools.find((t) => t.name === "seo_compare_pages");

    const call = (format: "json" | "markdown") =>
      client.callTool({
        name: "seo_compare_pages",
        arguments: {
          url: `${server.origin}/ours`,
          competitors: [`${server.origin}/theirs`],
          format,
        },
      });

    const json = await call("json");
    const markdown = await call("markdown");

    expect(compare?.inputSchema.properties).toMatchObject({
      competitors: { minItems: 1, maxItems: 5 },
    });
    expect(json.structuredContent).toMatchObject({
      kind: "comparison",
      gaps: [{ signal: "tables", rules: [], fix: [] }],
    });
    expect(firstText(markdown)).toContain(
      `# Comparison: ${server.origin}/ours`
    );
  });

  it("reports errors as isError results", async () => {
    const { client } = await connect();

    const result = await client.callTool({
      name: "seo_audit_page",
      arguments: {},
    });

    expect(result.isError).toBeTruthy();
  });
});
