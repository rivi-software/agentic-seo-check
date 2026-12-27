# @rivi-software/agentic-seo-check

## 1.7.0

### Minor Changes

- 0e34132: Fewer findings that ask for work nobody needs, from a user's first audit of their site:
  
  - `content.thin`, `h1.missing` and `canonical.missing` stay quiet on a page whose own `<meta name="robots">` says `noindex`, such as a login page. Before, `content.thin` advised noindex and went on firing after it was set. A noindex in the `X-Robots-Tag` header alone changes nothing, since preview hosts send it with every page.
  - `content.thin` leaves out pages marked up as a listing (`CollectionPage`, `SearchResultsPage` or a gallery), whose job is to lead to others.
  - `structured-data.missing-recommended` no longer asks an `Offer` for `priceValidUntil`. Google recommends it only where it applies, and a date made up to fill it can hide the result once it passes.
  - `structured-data.missing-recommended` and `aeo.entity-same-as-missing` report what an organization or person lacks once in the audit of a site, not on every page that repeats the markup. The finding is on the first page, and its evidence has the number of `pages` and the others' URLs in `alsoOn`. A re-check counts the repeats of an earlier audit as `notChecked`, never as fixed.
  - `structured-data.retired-type` says plainly to keep `FAQPage` and `HowTo` markup that matches the page.
  - `h1.missing` on a page that runs scripts points to `--render`, which tells whether JavaScript adds the heading.

### Patch Changes

- 0e34132: `audit -` and `aeo -` fail with exit code 2 when nothing, or only whitespace, is piped to them, and say so. Before, they audited an empty page: the SEO audit scored it 41 and the AEO audit 100, so a build or a `curl` that wrote nothing looked like a result. In the library, `auditTarget` and `auditAeoTarget` reject an empty `stdinHtml` the same way.

## 1.6.1

### Patch Changes

- d814695: The tool is tested with robots-parser 3.1.2, which reads robots.txt as RFC 9309 does: a `Crawl-delay` or `Sitemap` line inside a group no longer ends it, `/robots.txt` itself is always allowed, and a path with a space or another unencoded character matches its encoded form. It also matches in linear time and stops reading at 2 MB. The tool is also tested with domutils 4.1.2, which no longer overflows the stack or slows to quadratic time on deeply nested pages, and with Playwright 1.65.2, the optional dependency behind `--render`. The ranges in `package.json` are unchanged.

## 1.6.0

### Minor Changes

- 2b6b5f3: `HostedProfile`, the options `createMcpServer({ hosted })` takes, has an optional `paid` (`"subscription"` or `"per_call"`), which the hosted server sets on a call an account pays for (issue #229). No tool reads it yet, and a call without it behaves as before. The hosted server at https://agentic-seo.org/mcp is unchanged for anonymous callers. The local server and the CLI are unchanged.
- 9d40180: Subscribers of the hosted server's premium tier can measure lab performance with `lighthouse: true` on `seo_audit_page`, and `formFactor` for mobile or desktop (issue #222). The server asks Google's PageSpeed Insights, which runs Lighthouse on its own servers, so the audited site gets no request from this server for it, and only when robots.txt lets `agentic-seo-check` fetch the page. The performance and SEO scores, the lab metrics and the opportunities come back as the local `lighthouse` gives them; PageSpeed Insights has no agentic-browsing category, so that score is empty, and the `performance` block ends with `source: "pagespeed-insights"` and `notMeasured`, the categories the run did not return; a local Lighthouse run has neither. A run can take up to a minute and goes beside `render` when both are asked for, and the server keeps an answer for ten minutes. When Google's Lighthouse cannot load the page, the finding gives Google's reason. Without a subscription the option is an error that says so, and the server's free tier, the local server and the CLI are unchanged. A subscriber may ask for 5 runs a minute, named in the refusal as `lab_calls`.
  
  In the library, `AuditOptions` has `lab`, a `LabRunner` that `lighthouse` calls instead of launching Lighthouse, and `FetchOptions` has `labGate`, which decides whether the lab may visit a page (URL rules and robots.txt, with no request to the page). `pageSpeedInsights` builds a `LabRunner` from a Google API key, with an optional cache, and `LabUnavailableError` is what it throws when the quota is used up or Google fails.
- b4bfa9f: Subscribers of the hosted server's premium tier can render a page's JavaScript with `render: true` on `seo_audit_page` (issue #230), in a browser that fetches nothing itself: every request it makes goes through the server's own fetch, which obeys robots.txt and signs the request, and anything else is denied. Without a subscription the option is an error that says so, and the server's free tier, the local server and the CLI are unchanged. A subscriber may ask for 10 renders a minute; the limits that hold subscribers' calls are named in the refusals as `render_calls`, `daily_renders` and `paid_daily_requests`.
  
  In the library, `AuditOptions` has `browser`: `{ launch }`, a function that starts the browser to render with (any client with Playwright's API, typed as `RenderBrowser`), and optionally `maxRequests` and `maxBytesInFlight`. The browser then fetches nothing itself: each request it makes, GET and HEAD only, goes through the audit's `fetch` options, its gate and signature included, and a redirect is followed there. `FetchOptions` has `subresourceGate`, the gate of what a rendered page requests besides its own navigation, and the rendering result has `blockedRequests`, the page's requests that were blocked rather than sent; console errors about them are no longer reported. Without `browser`, `render` launches Playwright as before.

## 1.5.0

### Minor Changes

- 5654fce: The hosted server has two new tools for a large or slow site, whose crawl can outlast a client's wait for an answer (issue #209). `seo_start_crawl` takes `seo_crawl_site`'s options, starts the crawl in the background with the same caps and answers at once with an `id`. `seo_crawl_result` takes the `id` and answers `running` while the crawl runs, then the SEO audit (`audit: "seo"`, the default) or the AEO audit (`audit: "aeo"`) of the same crawl, or the crawl's failure, such as a site's refusal. The server keeps a result for 7 days, and anyone with the `id` can read it, so treat it as a secret. `seo_crawl_site` is unchanged. The local server and the CLI are unchanged.

## 1.4.0

### Minor Changes

- 09b5efa: `seo_crawl_site` and `seo_aeo_audit` take `urls`, a list of pages on one site to audit instead of crawling from `url`, and the CLI takes `--urls <file>`, one URL or path a line (issue #231). An agent that changed five pages audits those five, with the site-wide checks over them, and requests no page it did not list. Every URL must be on the origin of `url`, and the list holds at most `maxPages`. Links are checked, robots.txt and `Crawl-delay` are obeyed and the hosted server's limits count the call as a crawl, as before. The orphan check, which needs every page's links, is left out. The audit's `crawl` gains `pagesListed`, the number of pages listed.
  
  In the library, `auditSite` and `auditAeoSite` take `urls`.

## 1.3.2

### Patch Changes

- 0638568: The tool is tested with fast-xml-parser 5.12.1, which reads sitemaps with long attribute values faster, and Playwright 1.65.1, the optional dependency behind `--render`. The ranges in `package.json` are unchanged.

## 1.3.1

### Patch Changes

- 0ee023e: Give Agentic SEO Check its own icon (a search lens with a signal-green AI spark) in RIVI Software's tile and colours, replacing the RIVI Software five-bar mark in `assets/icon.svg`, the MCP server icons, the website, PDF reports, share cards and README lockups.

## 1.3.0

### Minor Changes

- de6e5cc: Share a full report as a secret link on agentic-seo.org (issue #192): `agentic-seo-check share <url>` runs the SEO and the AEO audit, uploads them, and prints a link to the website's report, as its form shows one, with the findings, their fixes and the downloads, that anyone with the link can open for 30 days. It works on a page, a site with `--crawl`, `localhost`, a staging site behind `-H` headers and a build directory, since the audits run on your machine; the report says the website did not request the pages itself, and search engines do not index it. With `--format json`, or piped, it prints `{ url, expiresAt, kind, seo, aeo }`.
  
  - `seo_share_report` on the local MCP server does the same for an agent, with `url` (and `crawl`) or `dir`.
  - `seo_share_report` on the hosted MCP server audits a public `url` (and with `crawl` its site) and keeps the report itself; the report says the hosted server ran it.
  
  Both tools say in their annotations that they are not read-only. The other tools are unchanged.
  
  In the library, `shareTarget(target, options)` audits and uploads, and `auditForShare` and `shareAudits` do each half; a refused upload throws a `ShareError`.
- 3bce1f5: Thirteen new rules catch framework defaults, canonical mistakes, temporary redirects and missing markup, each with its fix (issue #190):
  
  - `meta-description.generic`: the description a starter left in place, such as "Web site created using create-react-app" or "Generated by create next app".
  - `canonical.noindex-conflict`: a noindex page that also names another URL as canonical.
  - `canonical.fragment`: a canonical that ends in a `#fragment`.
  - `canonical.tracking-parameters`: a canonical with `utm_*`, `gclid` or `fbclid` in it.
  - `hreflang.lang-mismatch`: the page's own hreflang entry names another language than `<html lang>`.
  - `img.lcp-fetchpriority-missing`: the first large image of the first screen has no `fetchpriority="high"`, and no other image does.
  - `structured-data.video-missing`: a `<video>` with controls, or a YouTube, Vimeo, Wistia, Dailymotion or Loom player, without VideoObject markup.
  - `response.temporary-redirect`: a 302 or 307 that only moves to https, to or from www, or to another trailing slash or case.
  - `site.canonical-to-one-page` (crawl): three or more pages with distinct text all name the same page as canonical, as a canonical written once in a shared layout does.
  - `site.redirect-not-permanent` (crawl): http or the www variant redirects to the main site with a temporary redirect.
  - `aeo.article-author-not-visible`: the article's structured data names an author the page does not show.
  - `aeo.llms-txt-broken-links` (crawl): llms.txt links to pages the crawl read that answer 4xx or 5xx. The audit sends no extra requests for it.
  - `aeo.markdown-alternate-missing`: a site with llms.txt offers no Markdown version of its pages.
  
  An unknown name in `rules` or `--rule` now suggests an exact match after the dot first: `noindex` leads with `robots.noindex`.

## 1.2.0

### Minor Changes

- 1d7ce0f: `rules` and `disableRules`, and the CLI's `--rule` and `--disable`, take what a rule id has before its dot as well as a rule id or a category: `["robots", "og"]` runs every `robots.*` and `og.*` rule, though their categories are `indexing` and `social` (issue #187). Before, such a name failed as an unknown rule id. An unknown name in `rules` or `--rule` still fails, and the error now names the rule ids close to it: `response.status` gets `response.error-status`, `noindex` gets `robots.noindex` and then the other rules about noindex, each with what it requires, such as `(requires crawl)`.

## 1.1.5

### Patch Changes

- 2514585: The CLI and the local MCP server send their usage analytics and error reports to `https://g.rivi.software`, the reverse proxy PostHog runs for RIVI Software, which forwards them to the same EU project. Before, they went to `https://eu.i.posthog.com`. What an event carries, and the ways to turn it off, are unchanged.

## 1.1.4

### Patch Changes

- 87ab658: `install-browser` sends a `cli_command` event like the other commands: the flags given (`--with-deps`), the exit code and the duration, so a download that fails shows up (issue #173). Turn it off as before, with `agentic-seo-check telemetry disable`, `DO_NOT_TRACK=1` or `AGENTIC_SEO_CHECK_TELEMETRY=0`.
  
  On the hosted server, a tool call from a client that names itself neither in `initialize` nor in the call, such as claude.ai's, now has the product token of its headers as `$mcp_client_name` (`Claude-User`), and `$mcp_client_name_source` says where the name came from. Before, its calls had no client name. The local server is unchanged.

## 1.1.3

### Patch Changes

- 1a11247: `structured-data.missing-context` reads the host of a JSON-LD `@context`, so a context such as `https://example.com/schema.org` now gets the finding (issue #174). Before, any context with `schema.org` anywhere in it passed. `https://schema.org`, `http://schema.org/`, `www.schema.org`, `//schema.org` and a bare `schema.org` still pass.
  
  JSON-LD wrapped in an HTML comment that ends in `--!>` is read as it is with `-->`, rather than reported as invalid JSON.

## 1.1.2

### Patch Changes

- 5cb57a0: The hosted MCP server moved to `https://agentic-seo.org/mcp`, and the website to `https://agentic-seo.org`, one hostname for both (issue #168). The server's address is also its page: a browser that opens it gets the setup, the limits and the privacy notice. The former addresses, `https://mcp.agentic-seo.rivi.software/mcp` and `https://mcp.agentic-seo-check.rivi.software/mcp`, keep working, so clients set up with them need no change; the former pages, share links included, redirect to the same address on `agentic-seo.org`. The hosted server's requests keep their User-Agent and Signature-Agent for now. The MCP servers' instructions link the rules at `https://agentic-seo.org/rules`.

## 1.1.1

### Patch Changes

- a6d28f2: A crawl of a large site now fits in the hosted server's memory, and a local crawl or directory audit uses far less of it ([issue #165](https://github.com/rivi-software/agentic-seo-check/issues/165)). Before, every page kept its whole HTML until the audit ended, through the tags its findings quote, and kept its own copy of the menu and footer links every page repeats. A crawl of 100 pages of 600 KB with an 800-link menu needed a 256 MB heap; it now runs in 72 MB. On the website, a crawl of such a site ran out of memory partway and stopped without a report. The findings, their fixes and the audit JSON are unchanged.

## 1.1.0

### Minor Changes

- d88ba39: The CLI's text report shows its lists as tables, each with a header row in a rounded frame (issue #154): a crawl's pages, its findings by rule and its field data, and the rules of each category that `agentic-seo-check rules` lists. Before, they had no headers: nothing said that a page's first number was its score, and the rule ids and the field data's values started wherever the text before them ended. The field data now has a column for each metric. The last column of a table wraps, and a path too long for it breaks inside the path; when the other columns leave it too little room, its text goes under each row. Text from a page in Japanese, Chinese or Korean, or with emoji, counts as the two columns a terminal draws it in, so the frames and the wrapped text stay in line. The JSON and the Markdown report are unchanged.
- 4052df1: A page can now be compared with one to five competitors' pages, side by side, with what they have that it lacks ([issue #129](https://github.com/rivi-software/agentic-seo-check/issues/129)): `agentic-seo-check compare <url> <competitor-url>...`, and `seo_compare_pages` on the local and the hosted MCP server. The tool searches for no competitors: you, or your agent, bring them, from a search for the page's query, from the user, or from the pages an AI answer cited.
  
  Each page is requested once and gets both audits, and each site's robots.txt and llms.txt are read once. The answer is a new kind, `comparison`, with each page's SEO and AEO score and its `signals`: words, `<h2>` subheadings, question headings and how many are answered right under them, tables, lists, structured data types, the Article's author and dates, the AI search crawlers and answer bots robots.txt keeps out, llms.txt, response time and HTML size. With `--keyword` (`keyword`) it adds whether the phrase is in the title, an H1, the description and the text, and with `--field-data` (`fieldData`) real visitors' LCP, INP and CLS.
  
  - `gaps`: what at least half of the competitors read have and the page lacks, each with the competitors that have it and the `rules` and `fix` that close it on this page, such as `aeo.article-author-missing`, `aeo.question-not-answered-first`, `aeo.robots-blocks-answer-bot` or `keyword.not-in-title`. A gap no rule covers, such as more text or a table, gives the numbers and no edit.
  - `leads`: where the page is ahead.
  
  A gap is not a finding: it has no severity and changes no score. A competitor that cannot be read is listed with `skipped` and why, and left out of the gaps. Headers go to the page's own origin only, never to a competitor. On the hosted server a comparison is one tool call, each competitor's robots.txt is obeyed, and each competitor's site counts toward the sites a caller may audit in a day. The other tools and commands are unchanged.
  
  In the library, `comparePages(url, competitors, options)` returns a `Comparison`, and `renderComparisonMarkdown`, `renderComparisonText` and `compactComparison` render and trim it.

## 1.0.0

### Major Changes

- 7b67454: Agentic SEO Check is 1.0.0: what agents and CI depend on now follows semantic versioning (issue #150). That is each rule's id, severity, message and recommendation, the MCP tools' names and input schemas on the local and the hosted server, the CLI's flags and exit codes, and the audit JSON (`schemaVersion: 1`). Renaming, removing or changing the meaning of any of them now needs a major version. Before, a minor version could.
  
  Nothing else changes from 0.22.0: the rules, the tools, the flags and the JSON are the same.

## 0.22.0

### Minor Changes

- 2f322c3: Audits can now include what Google ranks on: the Core Web Vitals of real visits, from the Chrome UX Report ([issue #130](https://github.com/rivi-software/agentic-seo-check/issues/130)). `--field-data` on `audit` and `crawl`, and `fieldData` on `seo_audit_page` and `seo_crawl_site`, ask for the URL's record. That is Chrome's 75th percentile of LCP, INP, CLS, FCP and TTFB on phones over the last 28 days, or its origin's when the URL has too few visits. A crawl asks for its first 10 pages. Each page audit gets `fieldData`, and the text and Markdown reports show it.
  
  - `perf.field-lcp-poor`, `perf.field-inp-poor`, `perf.field-cls-poor`: LCP over 4 s, INP over 500 ms or CLS over 0.25 at the 75th percentile, as a warning.
  - `perf.field-lcp-needs-improvement`, `perf.field-inp-needs-improvement`, `perf.field-cls-needs-improvement`: LCP over 2.5 s, INP over 200 ms or CLS over 0.1, as info.
  
  Each fix takes what on the page is known to slow that metric: a lazy first image, scripts in `<head>`, images without a size, a missing viewport, the page's scripts. When the page shows none of these, the fix says where to look. A page without a record gets `fieldData.reason: "no-data"` and no finding.
  
  The CLI and the local MCP server need a free Google Cloud API key in `CRUX_API_KEY`, and fail with how to get one without it. The hosted server uses RIVI Software's own key and keeps each answer for a day. The query goes to Google, never to the audited site. A URL on `localhost`, a private network or an IP address is never sent, and neither is an audit with headers.
  
  In the library, `auditUrl` and `auditSite` take `fieldData: true`, or `{ apiKey, cache }`, and `PageAudit` has `fieldData`. A `FieldDataKeyError` is an `ExpectedError`.

## 0.21.0

### Minor Changes

- af3c956: Everything else the CLI prints on a terminal now has the text report's style (issue #144):
  
  - `--help` starts with the version, draws a rule after each heading, lists the commands in two groups and each audit's options in four (crawling, checks, output, requests), and dims choices and defaults. Before, it was commander's layout, with one list of 30 options for `audit`.
  - A usage error is a red `✖` line, with commander's suggestion under it, then the usage and the command for the help. Before, the command's whole help followed, which pushed the error off the screen. Piped, the whole help still follows, for agents. The CLI's own errors start with `✖`, where they started `agentic-seo-check:`.
  - `telemetry` says whether it is on and why, what is sent, where the choice is kept and the command that changes it, and `enable` says when the environment keeps it off. The first-run notice is wrapped to the terminal under a heading; piped, it is the one line it was.
  - `install-browser` shows each download and its percentage on the progress line, and says when the browser is installed. With `--with-deps`, or piped, Playwright's own lines show as before.
  - `mcp` and `agentic-seo-check-mcp`, started by hand in a terminal, say on stderr that they wait for an MCP client and how to add them to one. Started by a client, they print nothing new.
  - `rules` names the categories when `--category` matches none, suggests the nearest rule id for a mistyped `--rule`, and ends one rule in full with the command that checks only that rule.
  
  The JSON, the Markdown report, the flags and the exit codes are unchanged.

## 0.20.0

### Minor Changes

- 00b6aa5: The CLI's text report and progress are easier to follow on a terminal (issue #136):
  
  - The progress line has a spinner and, after two seconds, the time taken. It shows from the moment an audit starts. Before, a single page's fetch and a Lighthouse run printed nothing until they finished.
  - Each section's heading is followed by a rule to the terminal's width, so the parts of a long report stand out as it scrolls past.
  - The report ends with a summary that gives the score, its band and the counts again, then what to fix first. The terminal leaves the end of a report in view, so the verdict is there without scrolling back up. The section was called "Next".
  - `rules` sizes the id column for each category, so descriptions get the room at 80 columns.
  - With `-o`, stderr says what the report found next to where it went. `--fail-on` says how many findings it counted and that the exit code is 1. Errors are red, and `--help` is coloured on a terminal that shows colour.
  
  The JSON, the Markdown report, the flags and the exit codes are unchanged.

### Patch Changes

- 7f47dbc: Every MCP tool, on the local server and the hosted one, now sets all four annotation hints as explicit booleans: `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint` ([issue #138](https://github.com/rivi-software/agentic-seo-check/issues/138)). OpenAI's plugin guidelines ask for the first three on every tool, and for a tool that is safe to retry to say so. Before, every tool but `send_feedback` left out `destructiveHint`, and `seo_crawl_site`, `seo_lighthouse` and `seo_aeo_audit` left out `idempotentHint` too. The tools only read, so each now says it deletes nothing (`destructiveHint: false`) and that a second call has no further effect (`idempotentHint: true`), as an HTTP GET does. `send_feedback` is unchanged.

## 0.19.1

### Patch Changes

- 223f6cb: The Markdown report leaves out the control characters a page's text holds, as the text report does (GHSA-f4fr-vv3h-fxwg). Before, an escape sequence in a page's title, description, headings, link text or structured data reached the terminal of whoever printed the report: with `-f md`, from a `-o` file printed with `cat`, or from an MCP tool called with `format: "markdown"`, local or hosted. It could clear the screen, set the window title, hide text, show a link to somewhere other than it says or, in some terminals, write to the clipboard. The JSON keeps the page's text as it is.
  
  In the library, `renderMarkdown` and `renderAeoMarkdown` return the report without those characters.

## 0.19.0

### Minor Changes

- e15b19a: `rules` and `disableRules` take a rule category as well as a rule id, on every surface: `--rule structured-data`, or `rules: ["structured-data"]` in an MCP tool, runs every `structured-data.*` rule, and `--disable social` skips the Open Graph and Twitter card rules ([issue #121](https://github.com/rivi-software/agentic-seo-check/issues/121)). Agents on the hosted server passed a category to check one area of a page, and the call failed before it requested the page. Before, `rules` refused a category as an unknown rule id, and `disableRules` ignored it without a word.
  
  - A name that is neither a rule id nor a category is still refused, and the error now lists the categories the audit takes. A category of the other audit is refused as that audit's rule ids are: `aeo` in the SEO audit, `structured-data` in the AEO audit.
  - The hosted server's analytics give a `reason` for the input it refuses: `target` (neither `url` nor `html`), `unknown_rules` and `other_audit_rules`.
  
  In the library, `onlyRules` and `disableRules` take categories too, and the error for `onlyRules` that name no rule is a `RuleNamesError`, an `ExpectedError` with a `reason`.

### Patch Changes

- c300bd5: The local MCP server's analytics give a `reason` for input its tools refuse, as the hosted server's do ([issue #123](https://github.com/rivi-software/agentic-seo-check/issues/123)): `target` when a call names no `url`, `html` or `dir`, and `unknown_rules` or `other_audit_rules` when `rules` names no rule of the audit. Each value comes from a fixed list; the event still carries no argument's value.
  
  In the library, `ExpectedError` takes an optional `reason` in its options, and `RequestRefusedError`, `CallLimitError` and `RuleNamesError` keep theirs there.

## 0.18.1

### Patch Changes

- 3a6aacc: Request headers given with `-H`/`--header` (`headers`), such as a staging password or a cookie, now go to the origin of the audited URL only. Before, a redirect to another host, the external links a crawl checks with `--check-external`, and every request a page makes under `--render` or `--lighthouse` (third-party scripts, fonts, images) carried them too. A site that redirects to another host, such as `example.com` to `www.example.com`, now needs the audit to start at the address it answers at. The hosted server takes no headers and is not affected.

## 0.18.0

### Minor Changes

- 1ff96f8: Error tracking in the hosted MCP server now hears its own bugs (issue #93). Before, it missed most of them:
  
  - A rule that throws, a page a crawl leaves out, and a request it could not sign are now reported, in one request with the call's `$mcp_tool_call`, one event per bug.
  - When the server's own state fails, such as its Durable Object, the call is now an internal error that is reported. Before, the caller was told a limit had been hit.
  - When a tool throws after its work is done, the call is now an internal error that is reported. Before, it was counted as arguments the caller got wrong.
  - A day's count or a call's record that could not be kept, OpenAI's ranges that could not be fetched (on the daily schedule too), and signing keys that do not parse are now reported. Before, they reached the Worker's logs at most.
  
  A call's `$exception` also carries its client, the names of the arguments it gave, its options and how far it got, as its `$mcp_tool_call` does. The Worker's 500 sits in the caller's session.
  
  For a server built with the library's `createMcpServer({ hosted })`: a `HostedProfile.startCall` that refuses a call now throws a `CallLimitError`, which the package exports (with its `LimitReason`), to have it counted as `rate_limited`. Any other error it throws is now the server's own failure, `internal`, and `McpAnalytics.toolCall` gets the error.

## 0.17.0

### Minor Changes

- 98d1815: The hosted MCP server asks agents what a call is for, and hears more of what they do ([#101](https://github.com/rivi-software/agentic-seo-check/issues/101)). Its audit tools list `context` as required, though a call without it still works, and every tool takes an optional `llm_model` and `conversation_id`. Each answer ends with a second text block, `{"conversation_id":"…"}`, which the agent sends back with its next call, so the calls of one conversation share a session in the analytics across connections; the audit and `structuredContent` are unchanged. A fifth tool, `send_feedback`, lets an agent tell the developers about a capability it missed, a tool that failed or misled it, or something that worked well. Its analytics also name the model, the tool's description and the argument names (`$mcp_input_keys`), and a call to a tool the server lacks. The local server and the CLI are unchanged.

## 0.16.0

### Minor Changes

- 99619e6: The hosted server's `$mcp_tool_call` event now gives the `reason` when a refusal stops a crawl partway, such as `http_429`, `challenge`, `crawl_delay` or `site_requests` (issue #94). Such a crawl answers with the pages it read and `site.crawl-stopped` (`aeo.crawl-stopped` in the AEO audit), so its call is no error, and until now its event had no `reason`. In the library, `RequestGate` gains `crawlStopped`: a crawl calls it once with the refusal that stopped it.

## 0.15.0

### Minor Changes

- db8f8f7: The hosted server's tools take an optional `context`: a few words from the agent on what the call is for, such as "re-check the title fixes" (issue #84). No tool reads it, and the audit is the same with or without it. It goes to the hosted server's usage analytics in PostHog, as `$mcp_intent`, with every URL, path, quoted text, hostname, email and IP address replaced, cut to 300 characters. The tool's own rule ids stay. The same cleaning now also takes out hostnames in any script, such as `bäckerei-müller.de`, emails with non-ASCII characters, and IPv6 addresses. It applies to the messages of error reports too. A `context` longer than 1,000 characters is refused, as every capped input is.
  
  The hosted server's `$mcp_tool_call` event now also says what the call did:
  
  - the audit's score, finding counts and the ids of the rules that fired, as the CLI's `cli_command` lists them
  - for a re-check, the counts of fixed, open and new findings
  - the names of the arguments the call gave and its `format`, `detail` and `page_detail`, never an argument's value
  - from a fixed list, the limit or refusal that stopped it
  
  Never the hostname or anything from a page. The local server and the CLI send what they sent before.
  
  In the library, a `Refusal` and a `RequestRefusedError` have an optional `reason` from a fixed list (`robots_txt`, `http_403`, `http_429`, `challenge`, `address`, …), which the hosted gate sets.

## 0.14.0

### Minor Changes

- 56b478c: Error tracking in the CLI and the local MCP server now hears more of the tool's own bugs, and stops reporting the user's mistakes as crashes (issue #85). A rule that throws is reported with the rule's id. A page that a crawl leaves out because the audit failed on it is reported too, and the user is told in a new `tool.page-error` info finding, in the SEO and the AEO audit of a crawl. A bug met more than once in a run or a tool call sends one `$exception`, with `occurrences` counting it. A stack's files of the build are named by their TypeScript source, through the source maps the package ships. The CLI's error events carry the run's flag names, kind of target and format. An `--include` or `--exclude` pattern (`includePatterns`, `excludePatterns`) that is no regular expression now fails before any request, with a message that names it. An `-o` file the CLI cannot write fails with the reason. Neither is reported. Output piped into a reader that stops early, such as `| head`, no longer crashes the CLI with an `EPIPE` stack: the run ends with its own exit code.

## 0.13.1

### Patch Changes

- fdd7cca: The hosted server keeps what it counts in the EU (issue #78): the hashes of each caller's address and of the sites it audited today, the day's count of requests, and ChatGPT's address ranges. They are in one Cloudflare Durable Object in the `eu` jurisdiction, which runs and stores its data in the EU only. The README and the server's privacy notice say so.

## 0.13.0

### Minor Changes

- 9c8f02d: Thirteen more SEO rules, each from a search engine's or a standard's own documentation: Google Search Central, Bing, the sitemaps protocol and RFC 9309 (issue #77).
  
  - `canonical.paginated-to-first`: page 2 or later of a series names the first page as canonical.
  - `hreflang.canonical-other-language`: the canonical names the page's version in another language.
  - `links.hash-route`: links route through the URL fragment (`#/products`), which Google cannot read as pages. `links.missing-fragment` leaves these links to it.
  - `robots.unavailable-after`: an `unavailable_after` date that has passed (warning) or cannot be read (info).
  - `robots.max-image-preview-missing`: an article without `max-image-preview:large`, so Google Discover shows a small image.
  - `img.unsupported-format`: images in a format Google Images does not index (HEIC, TIFF, JPEG XL, PSD).
  - `structured-data.paywall-invalid`: paywalled content markup without a `.class` section Google can check.
  - `structured-data.self-serving-review`: an organization's review stars about itself, on its own site, which Google does not show.
  - `structured-data.site-name-missing`: a home page with structured data but no WebSite item for the site name.
  - `site.robots-txt-invalid-rule`: robots.txt paths that match nothing, rules above the first `User-agent`, and relative `Sitemap:` lines.
  - `site.sitemap-invalid-url`: sitemap `<loc>` values that are not full URLs, or are 2,048 characters or longer.
  - `site.sitemap-lastmod-missing` and `site.sitemap-lastmod-uniform`: a sitemap without `lastmod`, or with the same build time on every URL.
  
  `structured-data.invalid-value` now also checks `availability`, `itemCondition`, `eventStatus`, `eventAttendanceMode` and `employmentType` against the values Google lists, and `structured-data.retired-type` also reports Estimated Salary, Learning Video and Book Actions markup, which Google phased out in 2025.

### Patch Changes

- e78a869: Three findings no longer fire on pages that are fine:
  
  - `content.placeholder-text` looks for filler as templates write it ("Lorem ipsum dolor sit amet", "consectetur adipiscing"), or a paragraph, list item or heading that opens with "Lorem ipsum". A page that only mentions the words, such as an article about placeholder copy or the website's rules page, passes.
  - `loading.no-compression` says nothing when the audit runs in a Cloudflare Worker, the hosted server included. There the site's `Content-Encoding` never reaches the audit, so the rule flagged every page, compressed or not.
  - Cloudflare's HTTP 409 with `error code: 1001`, its answer for a name that does not resolve, is a DNS error, as Node's fetch reports one. The hosted server no longer reports `site.host-variant-not-redirected` for a www host that has no DNS record.
- 45c6438: The hosted server and the website crawl up to 100 pages, 5 links deep, with 100 link checks, where they crawled 25 pages, 3 deep, with 50 (issue #73). `seo_crawl_site` and `seo_aeo_audit` with `crawl` take these as their default and their maximum. One site may get 600 requests a minute from the hosted server, from all callers together, where it got 300.
  
  Each caller may now audit 10 different sites a day on the hosted server: an IP address, through the MCP server or the website's form. claude.ai's users together may audit 100, and ChatGPT's users 100. A site is its hostname, with `www.` counted as the same site. A page audit whose page redirects to another hostname, a subdomain included, uses a site for that hostname too, so `example.com` redirecting to `shop.example.com` uses two; a caller with no sites left gets a refusal for that audit. A caller may audit a site it already audited that day as often as it likes, so it can always check a fix again. The count starts again at 00:00 UTC. Audits of inline `html` and `seo_list_rules` count no site.
  
  To count the sites, the server keeps a hash of the caller's address and of each hostname. It makes both hashes with a random key that is new each day, and deletes them, with the key, at 00:00 UTC. The README, the server's landing page and the skill now list these limits.

## 0.12.0

### Minor Changes

- e0f2b2e: The CLI has a report for people who run it without a coding agent (issue #65). `--format text` is the new default on a terminal, where `md` was. It opens with the score and its band (good, fair or poor) and the counts. The page's facts follow in two columns. Errors and warnings come in full: each with what to do, and each edit as a `-` line for what is there now and a `+` line for what to write. Info findings take one line each, the evidence is left out, and the report ends with what to fix first and the commands to run next. A crawl lists its site-wide findings, the page findings by rule and the 10 pages that score lowest. `aeo` shows one line for the AI crawlers of each purpose that robots.txt lets in, and a line for each one it keeps out. `rules` lists the rules by category, or one rule in full.
  
  Colour follows the terminal (`NO_COLOR` and `FORCE_COLOR` work as usual). In terminals known to support OSC 8 hyperlinks, rule ids link to their documentation. Progress during a crawl takes one line on stderr, which each step rewrites. `--help` for each command ends with examples. Output that is piped stays JSON, `-f md` and `-f json` are unchanged, and `-o report.txt` writes the text report. The layout of `text` is not part of the contract: scripts and agents should read `json`. Text from the audited page has its control characters removed before it is printed. The library exports `renderText`, `renderAeoText` and `renderRulesText`. The `cli_command` event now also records the report's format.

### Patch Changes

- 8c683ae: The MCP servers' `$mcp_initialize` event no longer carries `$session_id`, so PostHog counts a session only once a tool is called: most connections, such as a chat that loads the hosted server's connector, call none. The hosted server now answers `initialize` with an `Mcp-Session-Id` header, a token with the session's id and the client's name, version and protocol revision that the client sends back with each request, so the calls of one connection share a session and name their client. The server keeps nothing, and the tools and their answers are unchanged.

## 0.11.0

### Minor Changes

- d8981c3: The AEO audit reads robots.txt for eight more AI crawlers, each from its operator's own documentation (issue #34): the answer bots Amzn-SearchBot and Amzn-User (Amazon, Alexa), meta-webindexer and meta-externalfetcher (Meta AI), MistralAI-Index (Mistral search) and YandexAdditional (Yandex AI answers), and the training bots Amazonbot and MistralAI-Training. Each is a new entry in `crawlers.bots`, so a site that blocks a new answer bot now gets an `aeo.robots-blocks-answer-bot` warning and a lower AEO score; a blocked training bot is info. A `YandexAdditionalBot` group counts as YandexAdditional's own, as Yandex reads either name, and the page is blocked when either group blocks it; `AiBot` has a new `aliases` field for such names. With `--ai-bots`, the probe also requests the page as each new bot that has a User-Agent, and sends PerplexityBot's and Perplexity-User's User-Agents in the form Perplexity documents now. MistralAI-User's `usedFor` names Vibe, and Perplexity-User's says robots.txt may not apply.

## 0.10.0

### Minor Changes

- 6c8c5dc: The CLI and the local MCP server report unexpected errors to RIVI Software's PostHog project (EU) as `$exception` events, so bugs show up without anyone opening an issue (issue #60). An event carries the error's type, its message with every URL, path, quoted text, hostname and address taken out, and its stack with each file named by its place in the package or in `node_modules`, never the directories above it. Failures the tool expects and explains, such as a refused request, a missing browser or a bad argument, are not reported. The same switches turn it off as the rest of the telemetry, and the first-run notice, which now names errors, shows once more to those who saw the old one. Errors the core throws for such failures are now `ExpectedError`s, a new export that `RequestRefusedError`, `RenderUnavailableError` and `LighthouseUnavailableError` extend.

## 0.9.0

### Minor Changes

- c181dc7: The CLI and the local MCP server send anonymous usage data to RIVI Software, in PostHog's EU cloud (issue #57): one `cli_command` event per run of `audit`, `crawl`, `aeo` and `rules` (the command, the names of the flags, the kind of target, the exit code, the duration, the counts and the ids of the rules that fired), and one `$mcp_tool_call` event per tool call of the local server (the tool, whether and how it failed, the duration, the MCP client). Never a URL, a hostname, a path, the HTML or anything from a page, and no id that outlives a run or a session. The first run says so on stderr. Turn it off with the new `agentic-seo-check telemetry disable`, or `DO_NOT_TRACK=1` or `AGENTIC_SEO_CHECK_TELEMETRY=0`; it is off wherever `CI` is set. The library sends nothing, and `startMcpServer` takes an optional `analytics` for those who want their own.

## 0.8.2

### Patch Changes

- cea5d09: The tool is called Agentic SEO Check wherever its name is text: the MCP server's title (`Agentic SEO Check by RIVI Software`), the Markdown report's footer, the CLI's `--help`, the prefix of an MCP tool's error (`Agentic SEO Check error: …`), the website and the hosted server's pages, llms.txt and the share images. Everything you type or match keeps its name: the package, the `agentic-seo-check` and `agentic-seo-check-mcp` commands, the MCP server's `name`, the User-Agent tokens and their robots.txt groups, so no config or script needs a change.

## 0.8.1

### Patch Changes

- e6bd2d5: Every MCP tool, on the local and the hosted server, now has its title in `annotations.title` as well, where directory listings read it, and each audit tool's description ends with links to its documentation: the README's section on that server and the rules page, where each rule links to the search engine's own documentation. `seo_lighthouse` also links to Lighthouse's documentation.

## 0.8.0

### Minor Changes

- 8d128e7: The CLI, the local MCP server and the library now send the product token `agentic-seo-check-local` in their User-Agent, and their crawls obey the robots.txt group for `agentic-seo-check-local`, or `*`. `agentic-seo-check` is the hosted server's token alone, so a robots.txt group for it no longer applies to crawls from your machine. The hosted server now obeys robots.txt for every request, an audit of one page included, waits between a crawl's requests as `Crawl-delay` asks, signs its requests with Web Bot Auth, and answers a site that turns it away with the site's answer alone (#41). For the library, `FetchOptions` gains `sign` and `RequestGate` gains `robotsTxt`.

## 0.7.1

### Patch Changes

- 54a4ccc: The hosted MCP server moved to `https://mcp.agentic-seo.rivi.software/mcp`, and the website to `https://agentic-seo.rivi.software`. The former address, `https://mcp.agentic-seo-check.rivi.software/mcp`, keeps working, so clients set up with it need no change; its pages redirect to the new hostname.

## 0.7.0

### Minor Changes

- a11d4e8: A hosted MCP server: RIVI Software runs the MCP server on Cloudflare at `https://mcp.agentic-seo-check.rivi.software/mcp`, free and with no install, account or key, for claude.ai, Cowork, ChatGPT and any client that connects over Streamable HTTP. It serves `seo_audit_page`, `seo_crawl_site`, `seo_aeo_audit` and `seo_list_rules` with the local server's names and options, less what needs your machine (`localhost`, build directories, rendering, Lighthouse, your headers and User-Agent, AI bot probes), and keeps each site and each caller to limits it states; the README's "Hosted server" section has each client's setup, the limits and what it cannot do. It deploys with every release.
  
  What the package gains for it, and what changes for everyone:
  
  - `createMcpServer({ hosted })` serves the hosted server's tools, through a profile that starts each call and gates its requests. `createMcpServer()` serves the local server's tools as before.
  - `FetchOptions.gate` is asked before every request and every redirect, and shown each answer; `fetchPage` throws `RequestRefusedError` for what it refuses. A crawl leaves a link, image or sitemap it was refused unchecked, never broken or missing, and stops at a refusal for the whole site with `site.crawl-stopped` (`aeo.crawl-stopped` in the AEO audit), without reporting orphan pages it could not see.
  - `response.truncated` and `aeo.page-truncated` (info) say when a page was larger than the audit reads (5 MB), so only its first part was audited; the audit's `response` then has `truncated: true`. The read now stops at the cap to the byte.
  - Crawls obey a robots.txt group for `agentic-seo-check`, falling back to `*` as RFC 9309 says. robots-parser read the audit's User-Agent as `Mozilla`, so such a group never applied before. A group that keeps out this tool alone is not reported as `site.robots-blocked-pages`, and one that keeps it from the start URL ends the crawl with an error that says so. The soft-404, http and www probes, too, ask only for what robots.txt lets the crawl request, so a site that disallows `/` gets none of them.
  - The `maxSitemaps` and `maxSitemapBytes` crawl options set how many sitemaps a crawl reads and how much of each; `site.sitemap-too-large` names the size the audit read up to.

## 0.6.1

### Patch Changes

- f2c0c57: `site.duplicate-titles`, `site.duplicate-descriptions` and `site.duplicate-h1` no longer group the language versions of one page: pages that name each other as hreflang alternates under different codes (and the pages joined to them that way), such as `/contact` and `/nl/contact` both titled "Contact". A page that is no version of them and shares the value is still reported, and only that page gets the fix. A one-way hreflang link, or two pages that call each other by the same code, does not count. `site.duplicate-content` still reports language versions whose text is the same, as Google counts untranslated versions as duplicates.

## 0.6.0

### Minor Changes

- f07c6d9: Playwright now installs with the tool as an optional dependency instead of being a peer, so `--render` works under `npx` and in a global install on any machine with Google Chrome or Edge. The new `install-browser` command downloads the Chromium build that the bundled Playwright expects, for a machine without Chrome (`npx @rivi-software/agentic-seo-check install-browser`; `--with-deps` also installs Chromium's system libraries on Linux).
  
  Lighthouse and chrome-launcher stay optional peers, since they add some 180 MB to every install. `tool.lighthouse-unavailable` now gives the command that adds them in a project, in a global install and with `npx -p`, and both `tool.*` findings point to `install-browser` when no Chromium launches.

## 0.5.0

### Minor Changes

- 65e3119: Findings now carry a `fix`: the exact edits that resolve them on this page, each saying where (`html`, `http`, `robots.txt`, `sitemap`, `llms.txt` or `asset`), what to do (`add`, `replace`, `remove`), the code there now as the server sent it and the code to write instead, with `{{…}}` slots for words only the author can write. The title and meta description rules have theirs; the other rules follow.
  
  Every finding also has a stable `id`, and the audits take two new options for checking a fix: `--rule` / `rules` runs only the named rules, and `--baseline` (an earlier audit's JSON) / `baseline` (its finding ids) adds `baseline` to the result with the findings since fixed, still open and new. A finding counts as fixed only when its rule ran again on its page. The Markdown report shows each edit and a Re-check section.
- b1b4fbf: Every AEO rule now carries a `fix`. robots.txt fixes quote the lines that block a bot and give it its own group, without touching a training bot that shares the group (when only AI bots share it, the fix quotes the group's user-agent lines whole, so the answer and training fixes applied together cannot leave its rules without a user-agent line); training opt-outs, Content-Signal and `__usage_ai-training` fixes say it is the site owner's choice. Opt-out fixes rewrite the robots meta tag or `X-Robots-Tag` without the directive, llms.txt fixes give the file with a link line per audited page, and answer-ready fixes add the paragraph under a question heading or the JSON-LD author and dates. `aeo.bot-probe-inconclusive` has no fix: it is about the audit.
- 9c6c328: Every page rule's finding now carries a `fix`: canonical, document, head, headings, hreflang, images, indexing, links, URL, loading, social, structured data, content, keyword and response rules, and `response.fetch-failed`. Edits quote the tag as the page writes it and give the rewritten tag: an absolute canonical or hreflang URL, `defer` on the blocking script, an `<h1>` turned into an `<h2>`, a price written as `19.99` with `priceCurrency`, a `301` in place of a meta refresh. Where a finding has two ways out, the fix takes the one that cannot hurt: it never deletes content, and indexing fixes say to keep a noindex that is deliberate. `structured-data.retired-type` has no fix, since the markup stays.
- aed5248: Every crawl and directory rule (`site.*`), every `--render` rule (`rendering.*`) and every `--lighthouse` rule now carries a `fix`. Site fixes name the file or response they change with `url`: the robots.txt line that blocks a page, the sitemap `<loc>` to remove or repoint, the `<a>` tag on the linking page with the final URL of a redirect, the response a redirect hop should send. A page blocked by robots.txt is taken out of the sitemap rather than unblocked, and a noindex page out of the sitemap rather than made indexable. Render fixes quote the tag the rendered page has, to send from the server; Lighthouse fixes name the LCP image, the unsized images and the blocking resources Lighthouse found. A file to rebuild (a script to split, an image to re-encode) is an `asset` replace at `whole file`, with no `current` and the size or time to aim for in `write`. `site.crawl-limit-reached` has no fix: it is about the audit.
  
  `performance` (with `--lighthouse`) now also lists what those fixes are built from: `lcpElement`, `unsizedImages`, `layoutShifts`, `renderBlocking`, `scripts`, and up to 10 `items` per opportunity and failed audit.
  
  `site.hreflang-no-return-link` no longer reports a page whose canonical names another URL (a parameter variant is folded into that URL, so nothing should link back to it), and counts a page whose `en` and `x-default` links name the same alternate once.
  
  A crawl now keeps its pages in the order a one-at-a-time breadth-first crawl reaches them, whatever order parallel requests finish in, so `site.url-variant-duplicate` and the duplicate rules call the same URL the page (and the other the variant) on every run.

## 0.4.0

### Minor Changes

- f89e16d: Findings now quote the text they are about, so an agent can show a reviewer the mistake it fixed. `meta-description.same-as-title` adds `description` to its evidence and `keyword.not-in-description` adds `description`. `site.duplicate-titles`, `site.duplicate-descriptions` and `site.duplicate-h1` quote the shared value as the first page writes it, not lowercased. The `seo-audit` skill now tells agents to put each title, description or canonical the audit found next to the value they changed it to in their pull request, with page text kept in code spans.

## 0.3.0

### Minor Changes

- d970018: Site audits now follow canonicals and hreflang links to where they point. Six rules: `site.canonical-target-broken`, `site.canonical-target-redirects`, `site.canonical-target-noindex` and `site.canonical-chain` for canonicals that point to a 4xx/5xx, a redirect, a noindex page or a page that names yet another canonical; `site.hreflang-target-invalid` for alternates that are broken, redirect, are noindex or are not canonical (an `x-default` that redirects to the visitor's language is fine); and `site.links-to-noindex` (info) for noindex pages the site links to, cart, search and account pages aside. A crawl probes same-site canonical and hreflang targets no link led to, within `maxLinkChecks`, and a directory audit checks them against the files when `baseUrl` is the production host.
- 1bdb19a: Add seven SEO rules for the head of a page and its indexing signals: `head.closed-early` (an element that does not belong in `<head>`, such as a pixel `<img>` or stray text, ends it, and Google ignores the metadata after it), `head.metadata-in-body`, `meta-refresh.redirect`, `charset.late`, `robots.conflicting`, `robots.malformed-directive` and `canonical.header-conflict` (an HTTP `Link` canonical that disagrees with the HTML one). Metadata that Next.js (15.2+) or React streams into a hidden part of `<body>` is reported as info, since Google reads it after rendering. Fixes: an inline SVG icon's `<title>` no longer counts as a second page title (`title.multiple`); `canonical.missing` and `charset.missing` accept a canonical in the `Link` header and a charset in the `Content-Type` header; and an `X-Robots-Tag` for one other crawler (`GPTBot: noindex`) no longer makes the page noindex for search engines.
- 56691ea: Add five rules for how a page loads, read from the HTML and its headers without a browser: `loading.no-compression` (HTML sent without gzip or Brotli), `loading.render-blocking-script` (scripts in `<head>` without `async`, `defer` or `type="module"`), `img.lazy-above-fold` (`loading="lazy"` on the first large image, or together with `fetchpriority="high"`), `img.srcset-missing` (images 640 pixels wide or more without `srcset`) and `favicon.missing` (the home page links to no icon for Google's search results). The `Content-Encoding` response header now appears in `response.headers`.
- 04976b1: Check robots.txt and sitemaps against what Google reads of them. Eight site rules: `site.robots-txt-too-large` (over 500 KiB), `site.robots-txt-unsupported-rule` (`noindex:` and `nofollow:` lines Google stopped reading in 2019, and `crawl-delay`, which it ignores), `site.robots-blocks-resources` (scripts and stylesheets the pages load that robots.txt keeps from Googlebot), `site.sitemap-too-large`, `site.sitemap-index-nested`, `site.sitemap-lastmod-invalid`, `site.sitemap-lastmod-future` and `site.sitemap-other-host`. Gzip sitemaps (`.xml.gz`) are now read instead of reported as an error, an empty `<urlset>` is a valid sitemap with no URLs, a sitemap larger than the 15 MB the audit reads (uncompressed) is reported as such instead of as unparsable or missing, and a directory audit no longer reads a sitemap path that leads outside the output directory. `robotsTxt.bytes` and `sitemaps.problems` are new in the site audit JSON.
- a553864: Check structured data values, not only which properties exist. `structured-data.invalid-value` reports prices with a currency symbol or a decimal comma, currencies that are not ISO 4217 codes, ratings outside their scale and breadcrumb trails with odd positions or crumbs without a URL; `structured-data.relative-url` and `structured-data.dangling-id` report relative URLs and `@id` references the page does not define. `structured-data.retired-type` says when markup asks for a rich result Google no longer shows (FAQPage since May 2026, HowTo, SpecialAnnouncement, ClaimReview, the sitelinks search box); the properties of such markup are no longer reported as missing. A review nested in a Recipe or Product no longer needs `itemReviewed`, and a Q&A page question may have only suggested answers.
- 6212406: Add seven SEO rules for URLs and links: `url.uppercase` and `url.underscores` (info, and they say not to rename URLs that are already indexed), `url.session-id`, `links.tracking-parameters` (campaign parameters on internal links), `links.local-host` (a canonical, `og:image`, image or script on localhost or a private address; info when only `<a>` links point there), `links.missing-fragment` (same-page links to ids the page lacks) and `https.mixed-content` (resources browsers block on an https page, and the ones they upgrade, which is all of them under `upgrade-insecure-requests`). The `Content-Security-Policy` response header now appears in `response.headers`.
- 656ffe6: Find URLs that serve one page twice. `site.url-variant-duplicate` reports a page that also answers 200 with its trailing slash toggled or its path in another case, without a redirect or a canonical back (a crawl requests these variants for a few pages, outside localhost, and reads the ones its links reached); `site.parameter-duplicates` reports URLs that differ only in their query string and show the same text; `site.broken-images` reports images that answer 4xx/5xx, with the pages that show them (up to 100 image URLs per crawl, and as files in build output). Fixes: pages that name another URL as canonical no longer count in `site.duplicate-content`, `site.duplicate-titles`, `site.duplicate-descriptions` and `site.duplicate-h1`, and a crawl no longer records one page twice when a link and a redirect reach it at the same time.

## 0.2.0

### Minor Changes

- db42662: Add an AEO (answer engine optimization) audit: the `agentic-seo-check aeo <target>` command and the `seo_aeo_audit` MCP tool check whether AI answer engines can reach, quote and trust a page, a crawled site or build output, with a separate score and 30 `aeo.*` rules. It reads robots.txt per AI crawler (search crawlers, answer bots such as OAI-SearchBot and PerplexityBot, training bots such as GPTBot), Content-Signal lines, the shared `__usage_ai-training` opt-out and `/llms.txt`; snippet and AI opt-outs (nosnippet, max-snippet, Bing's noarchive and nocache for Copilot, noai, data-nosnippet); answer-ready content (empty JavaScript app shells, questions without a direct answer, FAQ/HowTo markup the page does not show); and article authors, dates and entities. `--ai-bots` also requests the page with each AI bot's User-Agent to catch CDN or firewall blocks. The SEO audit and its score are unchanged.

## 0.1.1

### Patch Changes

- de8e754: `--help` and Markdown reports end with one line naming RIVI Software, and the MCP server introduces itself with a title, a description, a website and the RIVI mark as icons. The JSON an audit returns is unchanged. An unknown rule id inside the tool now fails with an error that names it, and a render or Lighthouse failure that throws something other than an `Error` is reported with its text instead of `undefined`.
