<p align="center">
  <a href="https://rivi.software">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/rivi-software/agentic-seo-check/main/assets/rivi-agentic-seo-check-on-dark.svg">
      <img src="https://raw.githubusercontent.com/rivi-software/agentic-seo-check/main/assets/rivi-agentic-seo-check.svg" alt="RIVI Agentic SEO Check" width="553">
    </picture>
  </a>
</p>

<p align="center">
  SEO and AEO analysis built for coding agents: a CLI and an MCP server that audit URLs,<br>
  static build output or raw HTML, and return findings an agent can act on.<br>
  Open source, from <a href="https://rivi.software">RIVI Software</a>.<br>
  <a href="https://agentic-seo.org">agentic-seo.org</a>: audit a page or a whole site in your browser, and read every rule.
</p>

<p align="center">
  <a href="https://github.com/rivi-software/agentic-seo-check/commits/main/"><img src="https://img.shields.io/github/check-runs/rivi-software/agentic-seo-check/main?nameFilter=CI%20%2F%20verify&label=CI" alt="CI status"></a>
  <a href="https://www.npmjs.com/package/@rivi-software/agentic-seo-check"><img src="https://img.shields.io/npm/v/@rivi-software/agentic-seo-check?color=0b6b3a" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@rivi-software/agentic-seo-check"><img src="https://img.shields.io/npm/dm/@rivi-software/agentic-seo-check?color=0b6b3a" alt="Monthly npm downloads"></a>
  <a href="https://github.com/rivi-software/agentic-seo-check/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-0b6b3a" alt="MIT License"></a>
  <a href="https://claude.ai/directory/agentic-seo-check"><img src="https://img.shields.io/badge/Claude_Directory-listed-0b6b3a" alt="Listed in the Claude Directory"></a>
  <a href="https://m8ven.ai/mcp/rivi-software-agentic-seo-check-1thaj2?s=readme"><img src="https://m8ven.ai/badge/mcp/rivi-software-agentic-seo-check-1thaj2?v=f32022844d8f8c8f91a6d0bf59dbd4b7" alt="M8ven Score"></a>
</p>

<p align="center">
  <a href="https://www.producthunt.com/products/agentic-seo-check?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-agentic-seo-check" target="_blank" rel="noopener noreferrer"><img alt="Agentic SEO Check - SEO and AEO audits with the fix for every finding | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1313023&amp;theme=dark&amp;t=1794510919421"></a>
</p>

<p align="center">
  <a href="#install">Install</a>
  ·
  <a href="#cli">CLI</a>
  ·
  <a href="#hosted-server">Hosted server</a>
  ·
  <a href="#mcp-server">MCP server</a>
  ·
  <a href="#agent-skill">Agent skill</a>
  ·
  <a href="https://github.com/rivi-software/agentic-seo-check/blob/main/CONTRIBUTING.md">Contributing</a>
  ·
  <a href="https://rivi.software">rivi.software</a>
</p>

<br>

Agentic SEO Check is one core with two interfaces:

- **CLI** `agentic-seo-check` with a report for people on a terminal, JSON when piped, Markdown on request, and CI-friendly exit codes.
- **MCP server** exposing eight tools for Claude Code, Cursor, Codex and any other MCP client. A [hosted server](#hosted-server) serves six of them, two more for a crawl in the background, and one for an agent's feedback, at `https://agentic-seo.org/mcp`, free and without an install, for claude.ai, ChatGPT and any client that connects over HTTP. It is listed in the [Claude Directory](https://claude.ai/directory/agentic-seo-check).

It audits **URLs** (production, staging, `localhost` dev servers), **static build output** (`dist/`, `out/`, `build/`) and **raw HTML**, and returns findings an agent can act on: a stable rule id, severity, what is wrong, the fix, a CSS selector for where it lives, and evidence with the current values. Each finding carries the exact edits that fix it, quoting the code to replace, and an id, so an agent can re-check only the rules it fixed and see which findings are gone, still open or new.

Two audits share that core: the **SEO audit** (`audit`, `crawl`) for search engines, and the **AEO audit** (`aeo`, answer engine optimization) for AI answer engines such as ChatGPT search, Claude, Perplexity, Google AI Overviews and AI Mode, Copilot and Gemini. Each has its own rules and its own score, so adding one never changes the other. A **comparison** (`compare`) puts a page beside competitors' pages and lists what they have that it lacks.

## What it checks

### SEO audit

| Area | Examples (194 rules, `agentic-seo-check rules` lists them) |
| --- | --- |
| On-page basics | title missing/long/short/placeholder ("React App"), meta description (and a framework default such as "Web site created using create-react-app"), H1 and heading outline, canonical (missing, conflicting, relative, pointing elsewhere, page 2 of a series pointing to page 1, a `#fragment` or tracking parameters in it, beside `noindex`), robots meta and `X-Robots-Tag`, `lang`, viewport, charset, doctype |
| Head and indexing | an element that ends `<head>` early (a pixel `<img>`, an `<iframe>`, stray text) so Google ignores the metadata after it, canonical, description or hreflang in `<body>`, meta refresh redirects, a charset declared past the first 1024 bytes, contradicting (`index` and `noindex`) or misspelled (`no-index`) robots directives, an `unavailable_after` date that has passed or cannot be read, an article without `max-image-preview:large` (small images in Google Discover), an HTTP `Link` canonical that disagrees with the HTML one |
| Social | Open Graph completeness, absolute `og:image`, `og:url` vs canonical, Twitter card |
| Images and links | alt text, filename-style alt, missing dimensions (CLS), formats Google Images does not index (HEIC, TIFF, JPEG XL, PSD), empty or generic anchor text, `href="#"`/`javascript:` anchors, hash routes (`#/products`) Google cannot read as pages, http links on https pages, internal nofollow |
| URLs | uppercase letters or underscores in the page's path (locale segments such as `en-US` aside), session ids in the URL or internal links, campaign parameters (`utm_*`, `gclid`) on internal links, canonical, `og:image`, images or scripts on `localhost` or a private address, same-page `#links` to ids the page lacks, mixed content (blocked scripts, stylesheets and frames apart from images browsers upgrade) |
| International | hreflang syntax, absolute URLs, self reference, x-default, a canonical that names the page's version in another language, an own hreflang entry in another language than `<html lang>`, return links (crawl) |
| Structured data | JSON-LD parse errors, `@context`/`@type`, required and recommended properties for Article, Product, Offer, Organization, WebSite, BreadcrumbList, LocalBusiness, Event, Recipe, VideoObject, JobPosting, QAPage, Review, SoftwareApplication and more, ISO 8601 dates; values Google cannot use (a price with a currency symbol or decimal comma, a currency that is not ISO 4217, a rating outside its scale, breadcrumb positions and crumbs without a URL, an `availability`, `itemCondition`, `eventStatus`, `eventAttendanceMode` or `employmentType` outside the values Google lists); relative URLs; `@id` references the page does not define; paywalled content markup without a `.class` section Google can check; review stars an organization gives itself; a home page without WebSite markup for the site name; a video (a `<video>` with controls, or a YouTube, Vimeo, Wistia, Dailymotion or Loom player) without VideoObject markup; markup for rich results Google retired (FAQPage, HowTo, SpecialAnnouncement, ClaimReview, the sitelinks search box, Estimated Salary, Learning Video, Book Actions); microdata too |
| Content | empty content, thin content (not on a page whose robots meta tag says noindex, nor on one marked up as a listing: `CollectionPage`, `SearchResultsPage` or a gallery), "lorem ipsum", readability, keyword presence in title/H1/body/description/URL and density |
| Response | 4xx/5xx, redirects and chains, a temporary redirect (302, 307) that only moves to https, www, a trailing slash or another case, slow HTML response, non-HTML content type, http instead of https, a page larger than the audit reads (5 MB) |
| Loading (no browser needed) | HTML sent without gzip or Brotli, scripts in `<head>` without `async`/`defer`, `loading="lazy"` on the first large image (or with `fetchpriority="high"`), a first large image without `fetchpriority="high"`, wide images without `srcset`, a home page without an icon link for Google's search results |
| Site-level (crawl or directory) | robots.txt (missing, blocking, disallowed pages, over 500 KiB, `noindex:` and `crawl-delay` lines Google ignores, CSS and JavaScript kept from Googlebot, paths that match nothing such as `Disallow: wp-admin/` or a full URL, rules above the first `User-agent`, a relative `Sitemap:`), sitemap (missing, invalid, noindex/non-canonical/broken/redirecting URLs, relative or over-long `<loc>` URLs, pages not in sitemap, orphan pages, over 50,000 URLs or 50 MB, an index inside an index, `lastmod` that is not W3C Datetime, lies in the future, is missing or is the same build time on every URL, URLs on another host; gzip sitemaps are read), broken internal links and images with their sources, redirected links and chains, duplicate titles/descriptions/H1s/content among canonical pages (language versions that name each other in hreflang may share a title, description or H1, not untranslated text), URLs that answer under a second spelling (`/page` and `/page/`, or another case) or a query string that changes nothing, deep pages, soft 404, http→https and www redirects (missing, or temporary), hreflang return links; three or more pages with distinct text that all name the same page as canonical (a canonical written once in a shared layout); canonicals that point to a broken, redirecting or noindex URL or to a page that names another canonical, hreflang alternates that are broken, redirect, noindex or not canonical, noindex pages the site links to |
| Rendering (`--render`, Playwright) | title/description/canonical/H1/content/links/structured data that only exist after JavaScript runs; noindex injected or removed by JavaScript; console errors |
| Performance (`--lighthouse`, Chrome) | LCP, CLS, TBT, FCP, Speed Index, TTFB with Core Web Vitals thresholds, Lighthouse opportunities with estimated savings, failed Lighthouse SEO and agentic-browsing audits |
| Real visits (`--field-data`, Chrome UX Report) | LCP, INP and CLS of real Chrome visits on phones over 28 days, the page's own or its origin's, against Google's thresholds at the 75th percentile: poor is a warning, needs improvement is info. FCP and TTFB come with them. A page with too few visits for a record gets no finding |

### AEO audit

| Area | Examples (35 rules, `agentic-seo-check rules --category aeo` lists them) |
| --- | --- |
| AI crawler access | robots.txt checked per bot: search crawlers whose index AI answers draw on (Googlebot, Bingbot, Applebot; blocked is an error), answer bots (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User, Google-Extended, DuckAssistBot, MistralAI-User, Amzn-SearchBot, Amzn-User, meta-webindexer, meta-externalfetcher, MistralAI-Index, YandexAdditional or YandexAdditionalBot; a warning) and training bots (GPTBot, ClaudeBot, Applebot-Extended, CCBot, meta-externalagent, Amazonbot, MistralAI-Training; info, since opting out of training is a legitimate choice). Also an unreachable robots.txt, `Content-Signal` lines (`ai-input=no`, invalid values), the shared training opt-out `User-Agent: __usage_ai-training`, and `/llms.txt` (missing, no H1 title, no links, links to pages the crawl read that answer an error, no Markdown version of any page) |
| Server blocks (`--ai-bots`) | requests the page with each AI bot's User-Agent and reports 403s, 429s and challenge pages that a CDN or firewall serves while robots.txt allows the bot |
| Snippet and AI opt-outs | noindex, `nosnippet` and `max-snippet` (Google AI Overviews and AI Mode), `noarchive` and `nocache` (Bing's controls for Copilot), `noai`/`noimageai`, `data-nosnippet` over a large share of the text; meta tags per crawler and scoped `X-Robots-Tag` values |
| Answer-ready content | an empty JavaScript app shell (most AI crawlers do not run JavaScript), question headings without a short direct answer, long text without subheadings, lists or tables, FAQPage/QAPage/HowTo markup whose questions, answers or steps the page does not show |
| Entity and freshness | article author missing or a bare name without url/sameAs, missing datePublished/dateModified, a structured-data date or author the page does not show, a home page without Organization or Person markup, entities without sameAs links |

## Install

Requires Node 22.19 or newer. Published on npm as [`@rivi-software/agentic-seo-check`](https://www.npmjs.com/package/@rivi-software/agentic-seo-check); the commands it installs are `agentic-seo-check` and `agentic-seo-check-mcp`.

```bash
npx @rivi-software/agentic-seo-check audit https://example.com   # no install
npm install -g @rivi-software/agentic-seo-check                  # or pnpm add -D / npm i -D in a project
agentic-seo-check --help
```

`--render` needs nothing extra on a machine with Google Chrome or Edge: Playwright installs with the tool as an optional dependency (left out by `--omit=optional`), and the renderer launches a Playwright-managed Chromium when present, else the installed Chrome or Edge. Without either, download the Chromium build the bundled Playwright expects (about 300 MB, into Playwright's shared browser cache):

```bash
npx @rivi-software/agentic-seo-check install-browser   # or: agentic-seo-check install-browser [--with-deps]
```

`--lighthouse` also needs Lighthouse, an optional peer kept out of the install because it adds some 180 MB. Install it next to the tool:

```bash
npm i -D lighthouse@13 chrome-launcher@1                                              # in a project
npm i -g @rivi-software/agentic-seo-check lighthouse@13 chrome-launcher@1             # global
npx -y -p @rivi-software/agentic-seo-check -p lighthouse@13 -p chrome-launcher@1 \
  agentic-seo-check audit https://example.com --lighthouse                           # npx
```

Lighthouse runs in Google Chrome, or in the Chromium `install-browser` downloads.

From source: `pnpm install && pnpm build && node dist/cli.js --help`.

## CLI

```bash
# one page (a text report on a terminal, JSON when piped or with --format json)
agentic-seo-check audit https://www.example.com/pricing

# whole site
agentic-seo-check crawl https://www.example.com --max-pages 100 --max-depth 4

# only the pages you changed, with the site-wide checks over them (one URL or path a line)
agentic-seo-check crawl https://www.example.com --urls changed.txt

# local dev server, ignore the dev robots.txt, include JS rendering comparison
agentic-seo-check audit http://localhost:3000 --crawl --ignore-robots --render

# static export, with the production origin for canonical/sitemap comparison
agentic-seo-check audit ./out --base-url https://www.example.com

# raw HTML from stdin
cat page.html | agentic-seo-check audit - --base-url https://www.example.com/page

# keyword focus, Lighthouse, Markdown report to a file
agentic-seo-check audit https://www.example.com/widgets --keyword "blue widgets" --lighthouse -o report.md

# real visitors' Core Web Vitals from the Chrome UX Report (a free Google Cloud API key)
CRUX_API_KEY=… agentic-seo-check audit https://www.example.com/widgets --field-data

# fix, then re-check only the rules you fixed, compared with the first run
agentic-seo-check audit ./out --base-url https://www.example.com --format json -o before.json
agentic-seo-check audit ./out --base-url https://www.example.com --rule title.generic,img.alt-missing --baseline before.json

# CI: exit 1 when errors exist, smaller output
agentic-seo-check audit https://staging.example.com --crawl --fail-on error --compact --no-info

# a page beside competitors' pages: what most of them have that it lacks, with the fix
agentic-seo-check compare https://www.example.com/widgets https://a.example/widgets https://b.example/widgets --keyword "blue widgets"

# AEO: AI crawler access, opt-outs and answer-ready content, with its own score
agentic-seo-check aeo https://www.example.com/guide
agentic-seo-check aeo https://www.example.com --crawl --max-pages 50
agentic-seo-check aeo https://www.example.com --ai-bots          # also catch CDN/firewall blocks
agentic-seo-check aeo ./dist --base-url https://www.example.com  # reads dist/robots.txt and dist/llms.txt

# share the full report as a secret link on agentic-seo.org, for 30 days
agentic-seo-check share https://www.example.com/pricing
agentic-seo-check share https://www.example.com --crawl --max-pages 25
agentic-seo-check share ./dist --base-url https://www.example.com

# rule reference
agentic-seo-check rules --category structured-data
agentic-seo-check rules --category aeo
agentic-seo-check rules --rule canonical.multiple

# the Chromium for --render and --lighthouse, where there is no Google Chrome
agentic-seo-check install-browser

# anonymous usage data: whether it is on, and turning it off
agentic-seo-check telemetry
agentic-seo-check telemetry disable
```

On a terminal the CLI prints a text report for people: the score and its band, the page's facts, the errors and warnings with each fix as `-` and `+` lines, the info findings one line each, and a summary that gives the score again, what to fix first and what to run next, so the verdict is in view once a long report has scrolled past. A crawl lists the page findings by rule and the 10 pages that score lowest, and `rules` the rules of each category, each in a table with a header row, framed, whose last column wraps. Colour follows the terminal (`NO_COLOR`, `FORCE_COLOR`), rule ids link to their documentation in terminals that show OSC 8 links, and progress takes one line of stderr, with a spinner and, after two seconds, the time taken. With `-o`, stderr says where the report went and what it found. Piped, it prints JSON. `--format` (`text`, `md` or `json`) chooses, and with `-o` the extension does (`.md` Markdown, `.txt` text, anything else JSON). The layout of `text` may change in any release: scripts and agents read `json`, which is the contract.

The rest of what the CLI prints on a terminal has the same style ([issue #144](https://github.com/rivi-software/agentic-seo-check/issues/144)). `--help` groups the commands and each audit's options, and dims their choices and defaults. A usage error is one red `✖` line, then the usage and the command for the help; piped, the whole help follows instead, for agents. `telemetry` says whether it is on, why, and the command that changes it. `install-browser` shows Playwright's downloads on the progress line, except with `--with-deps`, where sudo may ask for a password. `mcp`, started by hand in a terminal, says on stderr that it waits for an MCP client and how to add it to one.

`aeo` takes the same targets and output, crawl and request options as `audit`, plus `--ai-bots`; it has no `--keyword`, `--render`, `--lighthouse` or `--check-external`. With `--ai-bots`, the requests come from your machine with each bot's User-Agent, not from the bots' own IP ranges: a CDN that verifies bots may treat the real crawler differently, and the findings say so. Search crawlers and robots.txt-only tokens (Google-Extended, Applebot-Extended, YandexAdditional) are never impersonated.

`--rule` runs only the rules named (space- or comma-separated). It and `--disable` take a category, or what a rule id has before its dot, as well as a rule id: `--rule structured-data` runs every `structured-data.*` rule, `--rule robots` every `robots.*` rule, and `agentic-seo-check rules` lists each rule's category. A name `--rule` does not know fails, and the error names the rule ids that come close to it, the rules this audit runs first and the rest with what they require (`requires crawl`); `--disable` ignores a name it does not know. `--baseline` reads an earlier audit's JSON and adds `baseline` to the result: the findings since fixed, still open and new. Re-check with the same target and options as the first run; a finding counts as fixed only when its rule ran again on its page, and the rest are counted as `notChecked`. A crawl or directory baseline needs `--page-detail full` (the CLI default), so its page findings have ids.

Requests from the CLI and the local server carry the User-Agent `Mozilla/5.0 (compatible; agentic-seo-check-local/<version>; +https://github.com/rivi-software/agentic-seo-check)` unless `--user-agent` (`userAgent`) sets another. A crawl obeys robots.txt for the product token `agentic-seo-check-local`, or `*` when robots.txt has no group for it, unless `--ignore-robots` (`respectRobots: false`). The hosted server's token is `agentic-seo-check`, so a site can tell the two apart.

`-H`/`--header` (`headers`) adds request headers, such as `Authorization` or a cookie for a staging site. They go to the origin of the URL you audit and to no other: a redirect to another host, an external link the crawl checks, and the third-party scripts, fonts and images a page loads with `--render` or `--lighthouse` are requested without them. The same host over https counts as the same site when the URL you gave is http. So audit the address the site answers at: when `https://example.com` redirects to `https://www.example.com`, the headers stop at the redirect.

`--field-data` (`fieldData`) adds what Google ranks on: the Core Web Vitals of real visits, from the [Chrome UX Report](https://developer.chrome.com/docs/crux/api) ([issue #130](https://github.com/rivi-software/agentic-seo-check/issues/130)). It asks for the URL's record on phones, Chrome's 75th percentile of LCP, INP, CLS, FCP and TTFB over the last 28 days, and for its origin's when the URL has too few visits of its own; a crawl asks for its first 10 pages, and for the origin once, for the start page. The audit gets `fieldData`, and `perf.field-*` findings for LCP over 2.5 s, INP over 200 ms and CLS over 0.1 (warnings past 4 s, 500 ms and 0.25), whose fixes take what on the page slows that metric (a lazy first image, scripts in `<head>`, images without a size) and say where to look otherwise. Many small sites have no record, which says nothing against them: `fieldData` then says `"reason": "no-data"` and there is no finding. Field data moves over four weeks after a fix; `--lighthouse` measures the change at once. It needs a free API key: create one in the [Google Cloud console](https://console.cloud.google.com/apis/credentials) in a project with the [Chrome UX Report API](https://console.cloud.google.com/apis/library/chromeuxreport.googleapis.com) enabled, and set it as `CRUX_API_KEY`; without one, `--field-data` fails and says so. The query goes to Google with your key, never to the audited site. A URL on `localhost`, a private network or an IP address, and an audit with `-H` headers, is never sent.

`compare` (`seo_compare_pages`, `comparePages`) puts a page beside one to five competitors' pages ([issue #129](https://github.com/rivi-software/agentic-seo-check/issues/129)): the pages that rank for its query, or that an AI answer cited. It does not search for them; you, or your agent, bring them. It requests each page once and runs the SEO and the AEO audit on it, reads each site's robots.txt and llms.txt once, and returns each page's two scores and its `signals`: words, `<h2>` subheadings, question headings and how many have a short answer right under them, tables, lists, structured data types, the Article's author (none, a bare name, or one with a url or sameAs) and dates, with `--keyword` whether the phrase is in the title, an H1, the description and the text, the AI search crawlers and answer bots robots.txt keeps out, llms.txt, the response time (from where the comparison runs, so a site's distance counts too) and the HTML's size, and with `--field-data` real visitors' LCP, INP and CLS. `gaps` lists what at least half of the competitors read have and the page lacks (one of one, one of two, two of three), each with the competitors that have it, and the `rules` and `fix` that close it on this page where a rule covers it: an author without a url, an unanswered question, a robots.txt that keeps an answer bot out, a missing llms.txt, the keyword missing from the title. A gap no rule covers, such as more text, a table or FAQ markup, has the numbers and no edit, as only the author can write it. `leads` lists the reverse: where the page is ahead, for an agent reporting to its user. A gap is no finding: it has no severity and changes no score, and `compare` has no `--fail-on`. A competitor that cannot be read (an error status, no answer, or on the hosted server a refusal) is listed with `skipped` and why, and left out of the gaps; a page that cannot be read itself ends the comparison before any competitor is requested. `-H` headers go to the page's own origin alone, never to a competitor's. `compare` takes `--format`, `-o`, `--compact` and the request options as `audit` does.

`share` (`seo_share_report`, `shareTarget`) runs the SEO and the AEO audit of a page, of a site with `--crawl`, or of a build directory, uploads the result to [agentic-seo.org](https://agentic-seo.org), and prints a secret link to the website's report of it, as the website's form shows one: for a page every finding with its fix; for a site the findings across the site with their fixes, the page findings by rule with up to 10 example pages each, and the homepage's findings with their fixes; the facts, the AI crawlers, and the JSON, Markdown and PDF downloads. Send the link to a client, a colleague or a ticket; it needs no install to open. Anyone with the link can read the report for 30 days, after which the website deletes it; the link holds 128 random bits, so nobody finds it without being given it, and search engines do not index the page, which sends no referrer. The audits run on your machine, so `localhost`, a staging site behind `-H` headers and `./dist` work, and the report says that the website did not request the pages itself. The upload holds what the report shows, which includes the page's text, addresses, response headers and robots.txt: share what you would show the person you send it to. Your headers are never uploaded. A report may be 5 MB at most (crawl fewer pages for a larger site), and one address may share 5 reports a minute. `share` prints the link on a terminal, and with `--format json` (or piped) `{ url, expiresAt, kind, seo, aeo }` with the two scores and their counts. It takes the crawl and request options of `audit`, and `--base-url` and `--no-info`; a single file or stdin has no address to share.

Exit codes: `0` success, `1` findings at or above `--fail-on`, `2` usage or runtime error. Progress goes to stderr, the report to stdout.

## Hosted server

RIVI Software runs the MCP server on Cloudflare, free to use, with no account and no key:

```text
https://agentic-seo.org/mcp
```

It speaks MCP over Streamable HTTP, so it works where a local server cannot run: claude.ai, Cowork and the Claude apps, ChatGPT, and any machine without Node.

The same server is behind the form on [agentic-seo.org](https://agentic-seo.org): enter a URL and it shows the SEO and AEO audits of that page, with no assistant and no model in between: an overview with what to fix first and an index of the findings, then a tab for each audit with its findings grouped by category, and one for the AI crawlers that robots.txt lets in. Enter a site's homepage, a URL with no path and no query, and it crawls the site as `seo_crawl_site` does, within the same caps, and shows both audits of the site, in the same tabs: the findings across the site, the findings on the pages grouped by rule and by category, the homepage's own findings with their edits, and every page's scores. Each run counts as a tool call in the limits below, and a crawl as one of the crawls. A report downloads as JSON, copies as Markdown, or downloads as a PDF drawn in the browser: a cover with both scores, the contents, a summary with what to fix first, and every finding with its edits. A report's Share button posts its scores to X, LinkedIn or Bluesky with a link to a page of its own, whose card shows the hostname and both scores: the link holds the scores, signed, so the site still keeps no report. [The site's rules page](https://agentic-seo.org/rules) lists every rule, and each rule has a page of its own at `https://agentic-seo.org/rules/<id>`, which a report's findings link to: what it finds, what to change, when it runs, and how to run or skip it.

| Client | Setup |
| --- | --- |
| Claude Code | `claude mcp add --transport http agentic-seo-check https://agentic-seo.org/mcp` |
| claude.ai, Cowork, the Claude apps | Connect it from [its listing in the Claude Directory](https://claude.ai/directory/agentic-seo-check), or in Settings, Connectors, add a custom connector with the URL above; no sign-in either way |
| ChatGPT | a custom app (connector) with the URL above and no authentication, which needs developer mode (Settings, Apps, Advanced settings) |
| Cursor | `{ "mcpServers": { "agentic-seo-check": { "url": "https://agentic-seo.org/mcp" } } }` in `.cursor/mcp.json` |
| VS Code | `{ "servers": { "agentic-seo-check": { "type": "http", "url": "https://agentic-seo.org/mcp" } } }` in `.vscode/mcp.json` |

It has `seo_audit_page`, `seo_crawl_site`, `seo_aeo_audit`, `seo_compare_pages`, `seo_share_report` and `seo_list_rules`, with the same names and options as the local server's, less what needs your machine, `seo_start_crawl` and `seo_crawl_result`, and `send_feedback`, where an agent tells the developers about a capability it missed, a tool that failed or misled it, or something that worked well ([issue #101](https://github.com/rivi-software/agentic-seo-check/issues/101)). `seo_share_report` takes `url`, `crawl`, `includeInfo` and `timeoutMs`; the server keeps the report it audited for 30 days and answers with its secret link, whose page says the hosted server ran the audits. `seo_start_crawl` and `seo_crawl_result` are for a large or slow site, whose crawl can outlast a client's wait for an answer, about 60 seconds ([issue #209](https://github.com/rivi-software/agentic-seo-check/issues/209)): `seo_start_crawl` takes `seo_crawl_site`'s options, starts the crawl in the background with the same caps and answers at once with an `id`; `seo_crawl_result` takes the `id` and answers `running` while the crawl runs, then its SEO audit (`audit: "seo"`, the default) or the AEO audit of the same crawl (`audit: "aeo"`), or the crawl's failure, such as a site's refusal. Call it again after a minute while it runs. The server keeps a crawl's result for 7 days, in the EU, and anyone with the `id` can read it, so treat it as a secret. A background crawl counts as one crawl and one site, like `seo_crawl_site`. `seo_share_report`, `seo_start_crawl` and `send_feedback` are the tools that are not read-only. Each answer ends with a second text block, `{"conversation_id":"…"}`, which the agent sends back as `conversation_id` with its next call; the first block, the audit and `structuredContent` are as the local server gives them. Its requests come from Cloudflare's network, so it cannot reach `localhost`, private networks or IP addresses, read a build directory (`seo_audit_directory`, `dir`), render JavaScript (`render`, except for subscribers on the premium server, below) or run Lighthouse itself (`lighthouse`, `seo_lighthouse`, except for subscribers, below), send your headers or User-Agent to a site behind a login, or probe with AI bots' User-Agents (`aiBots`). For all of these, run the [local server](#mcp-server). Real visitors' Core Web Vitals (`fieldData`) work here too, on RIVI Software's own Chrome UX Report key, so the server needs none of yours.

Subscribers can render JavaScript on the premium server ([issue #230](https://github.com/rivi-software/agentic-seo-check/issues/230)), which the free server never does: its `seo_audit_page` takes `render: true` for a URL and compares the rendered page with the server's HTML. The browser fetches nothing itself. Every request it makes goes through the server's own fetch, which obeys robots.txt and signs the request as the audit's other requests are, follows a redirect itself, and sends GET and HEAD only, and Browser Run's guardrails deny anything else. The page's scripts, stylesheets, fonts and images count as the call's requests but not as sites of the day, and a render sends at most 200 requests. A request that is blocked rather than sent is counted in `rendering.blockedRequests`, and Chromium's console errors about it are left out of `rendering.console-errors`. Without a subscription, `render: true` is an error that says so. A subscriber may ask for 10 renders a minute, and the server renders 2,000 pages a day for all accounts together. The AEO audit has no render.

Subscribers can also measure lab performance on the premium server ([issue #222](https://github.com/rivi-software/agentic-seo-check/issues/222)): `seo_audit_page` takes `lighthouse: true`, with `formFactor` (`mobile` by default, or `desktop`), for a URL. The server asks Google's PageSpeed Insights, which runs Lighthouse on Google's servers and loads the page from there, so this server requests nothing of the audited site for it. It asks Google only when robots.txt lets `agentic-seo-check` fetch the page, and gives the site's refusal when it does not. The answer has the `performance` block as the local `lighthouse` gives it, with the performance and SEO scores, the lab metrics and the opportunities; PageSpeed Insights has no agentic-browsing category, so that score is empty. The block ends with `source: "pagespeed-insights"` and `notMeasured`, the Lighthouse categories the run did not return (`["agentic-browsing"]`), which a local run never has. A run can take up to a minute, and runs beside `render` when both are asked for; the server keeps each answer for ten minutes, so a fix you deploy shows on a check soon after, and a subscriber may ask for 5 a minute. Without a subscription the option is an error that says so. When the server has no key set up, or Google's quota is used up, the audit goes on and reports a `tool.lighthouse-unavailable` finding. When Google's Lighthouse could not load the page, the finding gives Google's reason, such as a name that does not resolve.

Every request it sends obeys robots.txt, an audit of one page included: the group for `agentic-seo-check`, or `*` when there is none. A crawl waits between requests to a site as its `Crawl-delay` asks, for 30 seconds at most in all. Each https request is signed with [Web Bot Auth](https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/), so a site can tell it from others that send its User-Agent. When robots.txt keeps the server out, or a site turns it away (a challenge page, a 403 or a 429), the server says so and leaves it at that, rather than reporting the refusal as the page.

It is free for everyone, so it keeps each site and each caller to a fair share:

| What | Limit |
| --- | --- |
| Requests to one site, from every caller together | 600 a minute |
| Tool calls from one IP address (`seo_list_rules` not counted, `send_feedback` counted) | 30 a minute, 3 of them crawls |
| Tool calls from claude.ai or ChatGPT, each platform one caller | 300 a minute, 30 of them crawls |
| Different sites from one IP address (inline `html` counts for none) | 10 a day; a site audited today can be audited again until 00:00 UTC, so re-checks after a fix never run out |
| Different sites from claude.ai or ChatGPT, each platform one caller | 100 a day |
| Requests to all sites together | 100,000 a day; past that, audits that request a site wait for 00:00 UTC |
| A crawl | 100 pages, 5 links deep, 4 requests at a time, 100 link checks, 10 sitemaps of up to 5 MB |
| A page | its first 2 MB (`response.truncated` says when a page was larger), within 15 seconds; inline `html` up to 2,000,000 characters |

A page audit whose page redirects to another hostname, a subdomain included, counts that hostname as a site too: `example.com` redirecting to `shop.example.com` uses two. A comparison is one tool call, and counts each competitor's site once it requests it: a page and three competitors use four. A competitor past the limit, or that robots.txt or its site keeps out, is listed in the comparison with that answer, and the comparison goes on with the rest. A call past a limit gets an error that names the limit, says when to try again and points to the local server, which has no limits. A crawl that reaches a limit, that a site starts refusing, or whose `Crawl-delay` adds up to more than 30 seconds stops early with `site.crawl-stopped` (`aeo.crawl-stopped`) and leaves what it did not request unchecked, never broken.

The server keeps no HTML you send and no headers, and no report but one `seo_share_report` shares, for 30 days, and no audit but one `seo_start_crawl` made, for 7 days, in the EU. With `fieldData`, the audited URL and its origin go to Google's Chrome UX Report API, under RIVI Software's key; each answer is kept in Cloudflare's cache for a day, under a hash of the query, since the report changes once a day. With a subscriber's `lighthouse` on the premium server, the audited URL goes to Google's PageSpeed Insights, under RIVI Software's key; each answer is kept in Cloudflare's cache for ten minutes, under a hash of the URL and the strategy. It records each tool call: the tool, the outcome, the duration, the number of requests and pages, and the hostname audited, and, for a page audit or a comparison, each other hostname it sent requests to (a competitor's site, or where a page redirected) with the requests it got (never the path, the query or your address), for three months, so a report about requests to a site can be checked against what the server sent. To count the different sites an address audits in a day, it keeps a hash of the address and of each hostname, keyed with a random key made for the day, in the EU, and deletes them with the key at 00:00 UTC. For usage analytics, each tool call also goes to PostHog, in the EU, as one event: the tool, whether it failed and how, the duration, the number of requests and pages, the MCP client, whether the call came from claude.ai's or ChatGPT's addresses, the audit's score, finding counts and the ids of the rules that fired (and a re-check's counts of fixed, open and new findings; for a comparison, the number of competitors, those skipped, gaps and leads, and the ids of the rules whose fix closes a gap), the names of the options the call gave and its `format` and `detail` (`seo_start_crawl` and `seo_crawl_result` send the names of their arguments only, never the crawl's `id`), and, from a fixed list, which limit or refusal stopped it ([issue #84](https://github.com/rivi-software/agentic-seo-check/issues/84)). Each audit tool takes a `context`, a few words from the agent on what the call is for, which only the analytics read and which a call may leave out, though the tools list it as required so that agents fill it in: it goes to PostHog with every URL, path, quoted text, hostname (in any script, such as `bäckerei-müller.de`), email and IP address replaced, cut to 300 characters; the ids of the tool's own rules stay. Each tool also takes an optional `llm_model`, the model the agent runs as, kept only in the shape of a model's id, and `conversation_id` ([issue #101](https://github.com/rivi-software/agentic-seo-check/issues/101)): the id the server issued with its last answer, which the analytics name a call's session after, so the calls of one conversation share a session across connections. The id is random, names no person, and the server keeps nothing of it. The event also names the tool's description, and an agent's `send_feedback` goes to PostHog as feedback rather than a tool call, each of its texts cleaned as `context` is and cut to 1,000 characters. A call to a tool the server does not have goes as the name it asked for, when it has a tool name's shape. Never the hostname, an option's value, the answer or your address. An error that may be a bug of the server's goes to PostHog as well, cleaned as [the CLI's](#telemetry) are: one that fails a call, a rule that throws, a failure of the server's own state or signing, and work after an answer that fails ([issue #93](https://github.com/rivi-software/agentic-seo-check/issues/93)). A call's error carries what its event says of the client and the options, never the `context`. The website counts visits and a short list of actions with PostHog too, without a cookie unless you accept one in its banner; once you accept, it also records your visit, with every field, the report and anything else that names the audited site masked ([issue #181](https://github.com/rivi-software/agentic-seo-check/issues/181)). [The server's page](https://agentic-seo.org/mcp), at the server's own address, has the setup, the limits and the privacy notice; [the page for site owners](https://agentic-seo.org/crawler), which its User-Agent links to, says how to recognise and block its requests. Report abuse of the hosted server, such as too many requests to one site, through [help.rivi.software/contact](https://help.rivi.software/contact); report a vulnerability as [SECURITY.md](SECURITY.md) says.

The server's Worker is in [`hosted/`](hosted/). The website at [agentic-seo.org](https://agentic-seo.org) is a Worker of its own beside it, on the same hostname. The server's former address, `https://mcp.agentic-seo.rivi.software/mcp` (and `https://mcp.agentic-seo-check.rivi.software/mcp` before it), keeps working, so clients set up with it need no change; the former pages redirect to `agentic-seo.org`. Both deploy with each change to the main branch, so they get a fix before the release that brings it to npm.

## MCP server

Add to a project `.mcp.json` (Claude Code reads it automatically):

```json
{
  "mcpServers": {
    "agentic-seo-check": {
      "command": "npx",
      "args": ["-y", "@rivi-software/agentic-seo-check", "mcp"]
    }
  }
}
```

Or `claude mcp add agentic-seo-check -- npx -y @rivi-software/agentic-seo-check mcp`. For `lighthouse`/`seo_lighthouse`, start the server with Lighthouse beside it: `"args": ["-y", "-p", "@rivi-software/agentic-seo-check", "-p", "lighthouse@13", "-p", "chrome-launcher@1", "agentic-seo-check", "mcp"]`. From a source checkout, use `node /absolute/path/to/agentic-seo-check/dist/mcp-bin.js` instead (this repo's own `.mcp.json` does that).

| Tool | Purpose |
| --- | --- |
| `seo_audit_page` | Audit one URL or an HTML string. Options: `keyword`, `render`, `lighthouse`, `formFactor`, `fieldData`, `includeInfo`, `disableRules`, `rules`, `baseline`, `headers`, `format` (json/markdown), `detail` (compact/full). |
| `seo_crawl_site` | Crawl and audit a site. Options: `maxPages`, `maxDepth`, `concurrency`, `delayMs`, `respectRobots`, `includeSubdomains`, `checkExternalLinks`, `includePatterns`, `excludePatterns`, `urls`, `pageDetail`, `fieldData`. |
| `seo_audit_directory` | Audit built HTML files in a directory. Options: `dir`, `baseUrl`, `maxPages`, `pageDetail`. |
| `seo_lighthouse` | Lighthouse performance + SEO + agentic-browsing for one URL. |
| `seo_aeo_audit` | AEO audit of one of `url` (with `crawl` for a site), `html` or `dir`. Options: `urls`, `aiBots`, `baseUrl`, `maxPages`, `maxDepth`, `concurrency`, `respectRobots`, `includeSubdomains`, `pageDetail`, `includeInfo`, `disableRules`, `rules`, `baseline`, `headers`, `format`, `detail`. |
| `seo_compare_pages` | Compare `url` with 1 to 5 `competitors`' pages: scores, signals, `gaps` with their fix and `leads`. Options: `keyword`, `fieldData`, `timeoutMs`, `userAgent`, `headers` (the page's origin only), `format`, `detail`. |
| `seo_share_report` | Run both audits of one of `url` (with `crawl` for a site) or `dir`, upload the report and answer with its secret link, as `share` does. Options: `baseUrl`, `maxPages`, `maxDepth`, `respectRobots`, `includeInfo`, `timeoutMs`, `userAgent`, `headers`. |
| `seo_list_rules` | Rule reference, filter by `category` or `rule`. |

Every audit tool also takes `rules` (run only these rule ids) and `baseline` (the `id` of each finding of the earlier audit) for a re-check, like `--rule` and `--baseline`. `rules` and `disableRules` take a category, or what a rule id has before its dot, as well as a rule id: `["structured-data"]` for a structured-data pass, `["robots", "canonical"]` for every `robots.*` and `canonical.*` rule. For a crawl or directory, run both audits with `pageDetail: "full"` so page findings have ids.

`fieldData` reads `CRUX_API_KEY` from the server's environment: add `"env": { "CRUX_API_KEY": "…" }` beside `args` in `.mcp.json`.

`urls` on `seo_crawl_site` and `seo_aeo_audit` (`--urls <file>` in the CLI) audits exactly those pages instead of crawling from `url`, such as the pages an agent just changed: every one on the origin of `url`, at most `maxPages`. Their links are checked and robots.txt is obeyed as in a crawl, and the site-wide checks run over the set, except the orphan check, which needs every page's links. No link is followed to a new page. The audit's `crawl.pagesListed` counts the pages listed.

`seo_compare_pages` searches for no competitors: the agent brings their URLs, from its own web search for the query, from the user, or from the pages an AI answer cited.

All tools are read-only but `seo_share_report`, which keeps a report on the website. Results are returned both as text (JSON or Markdown) and as `structuredContent`.

## Agent skill

`skills/seo-audit/SKILL.md` teaches an agent the loop of audit, apply each finding's `fix`, then re-check the rules it fixed against the first run, how to map rule ids to framework code (Next.js, Astro, Nuxt, SvelteKit, Remix, TanStack Start), and the caveats (preview-host noindex, localhost limits). It also has the agent put the title, description or canonical the audit found next to the fixed one in its pull request, so a reviewer sees each mistake without opening the site. Copy it to `.claude/skills/seo-audit/` in a project or `~/.claude/skills/` to make it available; this repo links it under `.claude/skills/`.

## Telemetry

The CLI and the local MCP server send anonymous usage data to RIVI Software, in PostHog's EU cloud, so we can see which commands, flags and rules are used and where calls fail ([issue #57](https://github.com/rivi-software/agentic-seo-check/issues/57)). Events go to `https://g.rivi.software`, a reverse proxy PostHog runs for us in front of its EU ingestion host. The first run says so on stderr.

- **The CLI** sends one `cli_command` event for each run of `audit`, `crawl`, `aeo`, `compare`, `share`, `rules` and `install-browser`: the command, the names of the flags you gave (never their values), the kind of target (`url`, `localhost`, `directory`, `file` or `stdin`; for `compare`, the page's), the report's format (`text`, `md` or `json`), the exit code, the duration, the number of pages, the findings per severity, the ids of the rules that fired (for `compare`, the pages it read, the number of `gaps`, and the rules whose fix closes one, with no findings to count), the version, Node's major version and the OS. It waits a second at most for the event to go, after the report is written.
- **The local MCP server** sends one `$mcp_tool_call` event per tool call (the tool, whether it failed and the kind of failure, the duration, the MCP client and its version, and for input it refuses a `reason` from a fixed list: `target` when a call names no `url`, `html` or `dir`, `unknown_rules` or `other_audit_rules` when `rules` names no rule of the audit) and one `$mcp_initialize` per connection, in the shape [PostHog's MCP Analytics](https://posthog.com/docs/mcp-analytics) reads. A connection's calls share a session; the `$mcp_initialize` has no `$session_id`, so a connection that calls no tool counts no session.
- **Errors** ([issues #60](https://github.com/rivi-software/agentic-seo-check/issues/60) and [#85](https://github.com/rivi-software/agentic-seo-check/issues/85)): both send an `$exception` event, in the shape [PostHog's error tracking](https://posthog.com/docs/error-tracking) reads, for each error that may be a bug: one that ends a run or fails a tool call, one in `--render`'s or `--lighthouse`'s own code, a rule that throws, a page a crawl leaves out because the audit failed on it, and one nothing caught. The event has the error's type (`TypeError`), its message with every URL, path, quoted text, hostname, email and IP address replaced (`fetch failed for <url>`), and its stack, with each file named by its place in the package or in `node_modules`, never the directories above it. A file of the build is named by the TypeScript file its source map points to (`src/core/audit.ts`), read from the maps the package ships. The event shares the run's or the session's id, and names the rule that threw, if one did; the CLI's also has the run's command, the names of its flags, the kind of target and the format, as its `cli_command` does. A bug met more than once in a run or a tool call is one event, with `occurrences` counting it, and a run or a call sends 10 at most; the local MCP server sends a call's errors with its `$mcp_tool_call`. A failure the tool expects and explains is not sent: a refused request, a missing browser or Lighthouse, an argument it cannot use (an `--include` pattern that is no regular expression, an `-o` file it cannot write), a timeout, or a reader that stops early (`| head`).
- **Never sent:** a URL, a hostname, a path, a header, the HTML, the arguments of a tool call, anything from a page or a report but the counts, an error's message as it was, or an id that lasts. Each CLI run gets a new id, and the server's lasts one session. No event asks PostHog for a location or a person profile, and the project discards IP addresses.

Turn it off with any of these:

```bash
agentic-seo-check telemetry disable   # kept in ~/.config/agentic-seo-check/telemetry.json (%APPDATA% on Windows)
DO_NOT_TRACK=1                        # for one run, or in your shell's profile
AGENTIC_SEO_CHECK_TELEMETRY=0
```

It is off wherever `CI` is set. `agentic-seo-check telemetry` says whether it is on and why, and `telemetry enable` turns it back on. The library sends nothing. The hosted server and the website have analytics of their own, described under [Hosted server](#hosted-server).

## Output shape

```jsonc
{
  "schemaVersion": 1,
  "kind": "page",                    // or "site"
  "url": "https://www.example.com/",
  "score": 67,                       // 100 - 15/error - 5/warning - 1/info, floored at 0
  "counts": { "error": 0, "warning": 6, "info": 3 },
  "summary": { "title": "…", "metaDescription": null, "canonical": null, "indexable": true, "h1": [], "wordCount": 25, "...": "…" },
  "findings": [
    {
      "rule": "meta-description.missing",
      "severity": "warning",
      "category": "meta",
      "message": "Page has no meta description.",
      "recommendation": "Add a unique meta description (about 70-160 characters) …",
      "fix": [                       // the exact edits that resolve this finding here; apply all of them
        {
          "in": "html",              // html, http (status, headers, redirects), robots.txt, sitemap, llms.txt or asset
          "action": "add",           // add `code` at `at`; replace swaps `current` for `code`; remove deletes `current`
          "at": "head",
          "code": "<meta name=\"description\" content=\"{{page description}}\">",
          "write": "A summary of this page in 70-160 characters …"   // what goes in the {{…}} slot
        }
      ],
      "selector": "head > meta[name=\"description\"]",
      "docs": "https://developers.google.com/search/docs/appearance/snippet",
      "url": "https://www.example.com/",
      "id": "meta-description.missing@1f2e3d4c"   // stable across audits of this page
    }
  ],
  "response": { "status": 200, "finalUrl": "…", "redirectChain": [], "timeMs": 142, "headers": { "content-type": "text/html" } },
  "fieldData": { "source": "url", "formFactor": "PHONE", "period": { "firstDate": "2026-10-13", "lastDate": "2026-11-09" },
    "lcpMs": { "p75": 2140, "good": 0.81, "needsImprovement": 0.12, "poor": 0.07 }, "inpMs": { "p75": 180, "...": "…" }, "...": "…" },  // with --field-data
  "performance": { "metrics": { "performanceScore": 99, "lcpMs": 848, "cls": 0, "...": "…" }, "opportunities": [] },   // with --lighthouse
  "rendering": { "raw": { "wordCount": 25 }, "rendered": { "wordCount": 137 }, "...": "…" }                         // with --render
}
```

A fix's `current` is quoted from the HTML the server sent, so an agent can find it in the template that renders it; a quote cut short at 500 characters ends in `…`. Text in `{{` `}}` is a slot for words only the author can write, such as a title or alt text; everything else in `code` is exact. An `asset` replace at `whole file` (a script to split, an image to re-encode) has no `current`, a slot for `code`, and the measurement and target in `write`. The code is built from the page's own markup, so review an edit like any other change before you commit it.

A fix holds at most 10 edits; a finding about more elements (23 skipped heading levels, 40 images without alt text) lists the first 10, and a re-check shows what is left. A few findings have no fix because there is nothing on the site to change: `site.crawl-limit-reached` and `aeo.bot-probe-inconclusive` describe the audit, `structured-data.retired-type` says Google stopped showing a rich result whose markup answer engines still read, and `tool.*` findings are about the tool: a browser or Lighthouse this machine lacks, or a rule or a page the audit failed on (`tool.rule-error`, `tool.page-error`), which is a bug to report.

With `baseline`, the result has `"baseline": { "fixed": [{ "id", "rule", "url", "message" }], "open": [ids], "new": [ids], "notChecked": 3 }` just before the findings. A new id is a problem the earlier audit did not have in that form: one a fix caused, or what is left of a finding fixed in part (a JSON-LD object's other wrong value). An earlier finding counts as fixed only when this audit ran its rule on its page and does not report it, also not as an info finding that `--no-info` hides; a finding whose id is numbered (`~1`, for findings a rule cannot tell apart) is never called fixed, and one the earlier audit had under another number is open, not new.

`fieldData.source` is `url` for the page's own record and `origin` for its origin's. Each metric has its 75th percentile (`p75`, in ms, or the score for `cls`) and the share of visits that were good, needed improvement and were poor; a metric the record lacks is `null`. A page without a record has `{ "source": null, "reason": "no-data", "message": "…" }`; the reason is `not-public` for a URL that is never sent and for HTML, a file, stdin or a directory's first 10 pages, which have no URL to ask for, and `unavailable` when the API did not answer.

Site audits add `crawl` stats, `robotsTxt`, `sitemaps`, `siteFindings`, `issues` (page findings rolled up per rule with example URLs) and `pages`.

A comparison has `kind: "comparison"`, and no score or findings of its own:

```jsonc
{
  "schemaVersion": 1,
  "kind": "comparison",
  "url": "https://www.example.com/widgets",
  "keyword": "blue widgets",          // with --keyword
  "auditedAt": "2026-11-12T10:00:00.000Z",
  "pages": [                          // the page first, then each competitor in the order given
    { "url": "https://www.example.com/widgets", "role": "page", "title": "…", "h1": "…", "score": { "seo": 71, "aeo": 58 },
      "signals": { "words": 420, "headings": { "h2": 3, "questions": 2, "answered": 0 }, "tables": 0, "lists": 1,
        "structuredData": ["Organization", "WebSite"], "author": "none", "dates": { "published": false, "modified": false, "visible": false },
        "keywordIn": { "title": true, "h1": false, "description": false, "body": true },
        "aiBots": { "allowed": 18, "blocked": 7, "searchCrawlersBlocked": [], "answerBotsBlocked": ["PerplexityBot"] },
        "llmsTxt": false, "responseMs": 640, "htmlKb": 88 } },
    { "url": "https://competitor.example/blue-widgets", "role": "competitor", "finalUrl": "…", "...": "…" },
    { "url": "https://other.example/widgets", "role": "competitor", "skipped": { "reason": "http-error", "message": "… answered HTTP 404." } }
  ],
  "gaps": [                           // most competitors first
    { "signal": "author", "message": "An author in the Article markup, with a url or sameAs: 1 of 1 competitor, not this page (none).",
      "competitors": ["https://competitor.example/blue-widgets"], "rules": ["aeo.article-author-missing"], "fix": [ { "in": "html", "...": "…" } ] },
    { "signal": "structuredData", "type": "Product", "message": "Product markup: 1 of 1 competitor, not this page.", "competitors": ["…"], "rules": [], "fix": [] }
  ],
  "leads": [ { "signal": "words", "message": "More text: this page (2,400 words), not 1 of 1 competitor (420 words).", "competitors": ["…"] } ]
}
```

A gap's `signal` is its path in `signals`; `structuredData` gaps add the `type`. `skipped.reason` is `refused` (on the hosted server: robots.txt, the site or a limit kept the request back), `unreachable` or `http-error`. With `--field-data`, `signals.coreWebVitals` holds the 75th percentile of LCP, INP and CLS, or `null` without a record, and a competitor rated better makes a gap with the `perf.field-*` rule's fix.

An AEO audit has `kind: "aeo"` and its own score:

```jsonc
{
  "schemaVersion": 1,
  "kind": "aeo",
  "target": "https://www.example.com/guide",
  "url": "https://www.example.com/guide",
  "source": "url",                   // or "crawl", "directory", "file", "html"
  "score": 89,                       // average page score minus weighted site-wide findings
  "counts": { "error": 0, "warning": 2, "info": 1 },
  "summary": {
    "pages": 1, "robotsTxt": "found", "llmsTxt": "missing",
    "searchCrawlersBlocked": [], "answerBotsBlocked": ["Google-Extended"], "trainingBotsBlocked": ["GPTBot"],
    "trainingPreference": "none",     // the __usage_ai-training group: "allowed", "disallowed" or "none"
    "blockedByServer": null,          // with --ai-bots: the bots the server refused
    "page": { "indexable": true, "googleSnippets": "allowed", "copilotAnswers": "allowed", "questions": 4, "...": "…" }
  },
  "findings": [ { "rule": "aeo.robots-blocks-answer-bot", "severity": "warning", "...": "…" } ],
  "crawlers": { "robotsTxt": "https://www.example.com/robots.txt", "status": "found", "contentSignals": [], "bots": [
    { "name": "OAI-SearchBot", "operator": "OpenAI", "purpose": "answer", "usedFor": "ChatGPT search results", "robotsGroup": "wildcard", "allowed": true, "blockedPages": 0 }
  ] },
  "llmsTxt": { "url": "https://www.example.com/llms.txt", "status": "missing", "...": "…" }
}
```

A crawl or directory adds `pages` (each page's score and summary) and `issues`. `findings` holds the site-wide findings plus every page finding, except for a site audited with `pageDetail: "summary"` (the MCP default), where page findings are only rolled up in `issues`.

## Library

```ts
import { auditUrl, auditSite, auditAeoUrl, comparePages, shareTarget, renderMarkdown, renderAeoMarkdown, renderComparisonMarkdown, renderText } from '@rivi-software/agentic-seo-check';

const page = await auditUrl('https://www.example.com/', { keyword: 'example', render: true });
const field = await auditUrl('https://www.example.com/', { fieldData: { apiKey: process.env.CRUX_API_KEY } }); // field.fieldData
const site = await auditSite('https://www.example.com/', { maxPages: 100 });
console.log(renderMarkdown(site));

const aeo = await auditAeoUrl('https://www.example.com/guide', { aiBots: true });
console.log(renderAeoMarkdown(aeo));

const comparison = await comparePages('https://www.example.com/widgets', ['https://competitor.example/blue-widgets'], { keyword: 'blue widgets' });
console.log(renderComparisonMarkdown(comparison)); // comparison.gaps, comparison.leads

// Both audits uploaded to agentic-seo.org: a secret link to the report, for 30 days.
const { link } = await shareTarget('https://www.example.com/pricing'); // link.url, link.expiresAt

// The CLI's text report: colour, OSC 8 links and the width are yours to choose.
console.log(renderText(page, { color: process.stdout.hasColors?.() ?? false, width: 100 }));
```

## Scope of this first version

- Crawls are breadth-first, same-site, HTML only, and obey robots.txt by default. `--render`/`--lighthouse` apply to the start page only during a crawl, and `--field-data` to its first 10 pages.
- Scores are indicative. Thresholds (title 30-60 chars, description 70-160, thin content 300 words, slow response 2 s, deep page depth 3) are configurable through the library `thresholds` option.
- The AEO audit reads what answer engines document: robots.txt tokens, Content-Signal, snippet controls, structured data. Whether an engine cites a page also depends on things no audit can see from outside (its index, its ranking, the question asked), so the AEO score says how ready a site is, not how often it is cited. llms.txt is reported at info level: no major answer engine has said it reads one.
- Sitemaps are read up to 15 MB each (uncompressed), and at most 25 of them; a larger one is reported, not checked. A page is read up to 5 MB. The hosted server reads less: 2 MB of a page, 10 sitemaps of 5 MB.
- Field data is for phones only, from the Chrome UX Report's latest 28 days; its weekly history is not read yet.
- A comparison reads pages, not sites, and finds no competitors itself: the caller brings them. It reads what the pages and their robots.txt and llms.txt show, never paid ranking or backlink data.
- Not included yet: rendering every page in a crawl, rank tracking, backlink data, AI-generated copy suggestions, tracking of citations in AI answers.

## Contributing

Bug reports, wrong findings, new rules and fixes are welcome from anyone. With Node 24 and pnpm 12:

```bash
pnpm install
pnpm run verify
```

`verify` runs what CI runs: format, lint, typecheck, tests, build, a check of the packed package, and the hosted server's typecheck, bundle and tests in workerd. `pnpm run dev audit https://example.com` runs the CLI from source. [CONTRIBUTING.md](https://github.com/rivi-software/agentic-seo-check/blob/main/CONTRIBUTING.md) covers proposing a change, what a pull request needs, the [Contributor License Agreement](https://github.com/rivi-software/agentic-seo-check/blob/main/CLA.md) you accept once, and how releases reach npm, and [AGENTS.md](https://github.com/rivi-software/agentic-seo-check/blob/main/AGENTS.md) is the brief for coding agents working on the tool itself. Everyone who takes part follows the [code of conduct](https://github.com/rivi-software/agentic-seo-check/blob/main/CODE_OF_CONDUCT.md). [SECURITY.md](https://github.com/rivi-software/agentic-seo-check/blob/main/SECURITY.md) says how to report a vulnerability privately.

## License

Licensed under the [MIT License](https://github.com/rivi-software/agentic-seo-check/blob/main/LICENSE). Copyright © 2026 RIVI Software.

<br>

<p align="center">
  <a href="https://rivi.software">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/rivi-software/agentic-seo-check/main/assets/rivi-mark-on-dark.svg">
      <img src="https://raw.githubusercontent.com/rivi-software/agentic-seo-check/main/assets/rivi-mark.svg" alt="RIVI Software" width="36" height="36">
    </picture>
  </a>
</p>

<p align="center">
  <sub>RIVI Agentic SEO Check is made by <a href="https://rivi.software">RIVI Software</a>, which builds software for radio stations. Created in <a href="https://t3.codes">T3 Code</a>.</sub>
</p>
