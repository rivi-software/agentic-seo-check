import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

import { afterEach, describe, expect, it, vi } from "vitest";

import { auditAeoDirectory, auditAeoTarget } from "../src/core/aeo/audit.js";
import { auditDirectory, auditHtml, auditTarget } from "../src/core/audit.js";
import { ExpectedError } from "../src/core/errors.js";
import { pageScore } from "../src/core/score.js";
import type { Finding } from "../src/core/types.js";

const URL_ = "https://www.example.com/login";

const jsonLd = (...items: unknown[]) =>
  items
    .map(
      (i) => `<script type="application/ld+json">${JSON.stringify(i)}</script>`
    )
    .join("");

const page = (head = "", body = "<p>Sign in.</p>") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign in to Widget Co</title>${head}</head><body>${body}</body></html>`;

const findingsOf = async (
  html: string,
  headers: Record<string, string> = {}
): Promise<Finding[]> => {
  const audit = await auditHtml(html, {
    url: URL_,
    source: "url",
    response: {
      status: 200,
      finalUrl: URL_,
      redirectChain: [],
      timeMs: 50,
      contentType: "text/html; charset=utf-8",
      headers,
    },
  });

  return audit.findings;
};

const among = (findings: Finding[], rules: string[]) =>
  rules.filter((r) => findings.some((f) => f.rule === r));

const CONTENT = ["canonical.missing", "content.thin", "h1.missing"];

describe("a page kept out of search", () => {
  it.each(["noindex", "noindex, follow", "none"])(
    "is not asked for more text, an <h1> or a canonical when its robots meta tag says %s",
    async (content) => {
      const findings = await findingsOf(
        page(`<meta name="robots" content="${content}">`)
      );

      expect(among(findings, CONTENT)).toStrictEqual([]);
      expect(among(findings, ["robots.noindex"])).toHaveLength(1);
    }
  );

  it("still is when the page can be found", async () => {
    expect(among(await findingsOf(page()), CONTENT)).toStrictEqual(CONTENT);

    // One engine's tag leaves the page in the others.
    const oneEngine = await findingsOf(
      page('<meta name="bingbot" content="noindex">')
    );

    expect(among(oneEngine, CONTENT)).toStrictEqual(CONTENT);
  });

  it("still is when only the X-Robots-Tag header says noindex, as preview hosts send for every page", async () => {
    const findings = await findingsOf(page(), { "x-robots-tag": "noindex" });

    expect(among(findings, CONTENT)).toStrictEqual(CONTENT);
  });
});

describe("content.thin", () => {
  const context = "https://schema.org";

  it.each([
    ["alone", { "@context": context, "@type": "CollectionPage" }],
    [
      "beside another type",
      { "@context": context, "@type": ["CollectionPage", "WebPage"] },
    ],
    [
      "in a @graph",
      { "@context": context, "@graph": [{ "@type": "CollectionPage" }] },
    ],
  ])(
    "leaves a page that lists others alone, with CollectionPage %s",
    async (_, item) => {
      const findings = await findingsOf(page(jsonLd(item)));

      expect(among(findings, ["content.thin"])).toStrictEqual([]);
    }
  );

  it("still fires on a short page that only links or holds a list", async () => {
    const findings = await findingsOf(
      page(
        jsonLd({
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: "Widgets",
          isPartOf: { "@type": "CollectionPage", name: "Catalogue" },
          mainEntity: { "@type": "ItemList", itemListElement: [] },
        })
      )
    );

    expect(among(findings, ["content.thin"])).toHaveLength(1);
  });
});

/** What h1.missing recommends for a page with this in its <head>. */
const h1Advice = async (head: string) => {
  const findings = await findingsOf(page(head));

  return findings.find((f) => f.rule === "h1.missing")?.recommendation;
};

describe("h1.missing", () => {
  it("points a page that runs scripts at --render, and no other", async () => {
    await expect(
      h1Advice('<script src="/app.js" async></script>')
    ).resolves.toContain("--render");
    await expect(h1Advice("")).resolves.not.toContain("--render");
  });
});

describe("structured data nobody needs to change", () => {
  it("asks an Offer for no priceValidUntil: a price without an end date has none", async () => {
    const findings = await findingsOf(
      page(
        jsonLd({
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: "Widget Planner",
          applicationCategory: "BusinessApplication",
          operatingSystem: "Web",
          offers: {
            "@type": "Offer",
            price: "4.99",
            priceCurrency: "USD",
            category: "subscription",
          },
        })
      )
    );

    const missing = findings.flatMap((f) =>
      f.rule === "structured-data.missing-recommended" &&
      f.evidence?.["type"] === "Offer"
        ? [f.evidence["missing"]]
        : []
    );

    expect(missing).toStrictEqual([["availability", "url"]]);
  });

  it("says to keep FAQPage and HowTo markup, and leaves the choice open for the rest", async () => {
    const context = "https://schema.org";

    const findings = await findingsOf(
      page(
        jsonLd(
          { "@context": context, "@type": "FAQPage" },
          { "@context": context, "@type": "HowTo", name: "Mount a widget" },
          { "@context": context, "@type": "ClaimReview" }
        )
      )
    );

    const advice = findings.flatMap((f) =>
      f.rule === "structured-data.retired-type" ? [f.recommendation] : []
    );

    expect(advice).toStrictEqual([
      expect.stringMatching(/^Keep it /u),
      expect.stringMatching(/^Keep it /u),
      expect.stringContaining("or remove it"),
    ]);
  });
});

const organization = (name: string, extra = {}) => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  name,
  url: "https://www.example.com/",
  logo: "https://www.example.com/logo.png",
  ...extra,
});

/** Where a rule fired in a site's audit, and the other pages each finding names. */
const found = (findings: Finding[], rule: string) =>
  findings.flatMap((f) =>
    f.rule === rule
      ? [[f.url, f.evidence?.["pages"], f.evidence?.["alsoOn"]]]
      : []
  );

describe("an entity every page names", () => {
  let dir: string | undefined;

  afterEach(async () => {
    if (dir) {
      await rm(dir, { recursive: true, force: true });
      dir = undefined;
    }
  });

  /** A build of a home page and pages /a/ and /b/, each with the JSON-LD given for it. */
  const build = async (pages: { index: unknown; a: unknown; b: unknown }) => {
    const root = await mkdtemp(path.join(tmpdir(), "entities-"));
    dir = root;
    const links = '<a href="/a/">A</a> <a href="/b/">B</a>';

    await Promise.all(
      Object.entries(pages).map(async ([name, item]) => {
        const folder = name === "index" ? root : path.join(root, name);
        await mkdir(folder, { recursive: true });
        await writeFile(
          path.join(folder, "index.html"),
          page(jsonLd(item), `<h1>${name}</h1>${links}`)
        );
      })
    );

    return root;
  };

  const RULES = {
    seo: "structured-data.missing-recommended",
    aeo: "aeo.entity-same-as-missing",
  };

  const HOME = "http://localhost/";
  const A = "http://localhost/a/";
  const B = "http://localhost/b/";

  it("is asked for sameAs once in a site's audit, on the first page, which names the others", async () => {
    const same = organization("Widget Co");
    const target = await build({ index: same, a: same, b: same });
    const seo = await auditDirectory(target);
    const aeo = await auditAeoDirectory(target);
    const once = [[HOME, 3, [A, B]]];

    expect(
      found(
        seo.pages.flatMap((p) => p.findings),
        RULES.seo
      )
    ).toStrictEqual(once);
    expect(found(aeo.findings, RULES.aeo)).toStrictEqual(once);

    // The counts, scores and rollup follow.
    for (const p of seo.pages) {
      expect(p.counts.info).toBe(
        p.findings.filter((f) => f.severity === "info").length
      );
      expect(p.score).toBe(pageScore(p.counts));
    }

    expect(aeo.pages?.map((p) => p.counts.info)).toStrictEqual([1, 0, 0]);
    expect(aeo.pages?.map((p) => p.score)).toStrictEqual([99, 100, 100]);

    expect(
      [...seo.issues, ...(aeo.issues ?? [])].flatMap((i) =>
        i.rule === RULES.seo || i.rule === RULES.aeo ? [i.pages] : []
      )
    ).toStrictEqual([1, 1]);
  });

  it("is told apart by name, and by what its markup lacks", async () => {
    const target = await build({
      index: organization("Widget Co"),
      a: organization("Gadget Co"),
      b: organization("Widget Co", { logo: undefined }),
    });

    const seo = await auditDirectory(target);
    const aeo = await auditAeoDirectory(target);

    expect(
      found(
        seo.pages.flatMap((p) => p.findings),
        RULES.seo
      )
    ).toHaveLength(3);
    expect(found(aeo.findings, RULES.aeo)).toHaveLength(2);
  });

  it("is one business under two of its types, and not the person of the same name", async () => {
    const target = await build({
      index: organization("Widget Co"),
      a: organization("Widget Co", { "@type": "LocalBusiness" }),
      b: organization("Widget Co", { "@type": "Person" }),
    });

    const aeo = await auditAeoDirectory(target);

    expect(found(aeo.findings, RULES.aeo)).toStrictEqual([
      [B, undefined, undefined],
      [HOME, 2, [A]],
    ]);
  });

  it("is not reported as fixed on the pages that stopped repeating it", async () => {
    const same = organization("Widget Co");
    const target = await build({ index: same, a: same, b: same });

    // Each page audited alone reports its own, as an audit from before did for a site.
    const alone = await Promise.all(
      [HOME, A, B].map(
        async (url) => await auditHtml(page(jsonLd(same)), { url })
      )
    );

    const baseline = alone.flatMap((p) =>
      p.findings.flatMap((f) =>
        f.rule === RULES.seo && f.id ? [{ id: f.id }] : []
      )
    );

    expect(baseline).toHaveLength(3);

    const { baseline: compared } = await auditDirectory(target, { baseline });

    expect(compared?.fixed).toStrictEqual([]);
    expect(compared?.open).toStrictEqual([baseline[0]?.id]);
    expect(compared?.notChecked).toBe(2);
  });
});

const piped = (text: string) => {
  vi.spyOn(process, "stdin", "get").mockReturnValue(
    // SAFETY: the audits only iterate over stdin, which every Readable supports.
    Readable.from(text ? [Buffer.from(text)] : []) as typeof process.stdin
  );
};

describe.each([
  ["SEO", auditTarget],
  ["AEO", auditAeoTarget],
])("the %s audit of stdin", (_, audit) => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(["", " \n\t\n"])(
    "fails on %j rather than score a page nobody gave",
    async (text) => {
      piped(text);

      const run = audit("-");

      await expect(run).rejects.toBeInstanceOf(ExpectedError);
      await expect(run).rejects.toThrow("Nothing to audit on stdin");
    }
  );

  it("reads the HTML piped to it", async () => {
    piped(page());

    await expect(audit("-")).resolves.toMatchObject({ target: "stdin" });
  });
});
