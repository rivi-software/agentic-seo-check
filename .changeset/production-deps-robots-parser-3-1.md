---
"@rivi-software/agentic-seo-check": patch
---

The tool is tested with robots-parser 3.1.2, which reads robots.txt as RFC 9309 does: a `Crawl-delay` or `Sitemap` line inside a group no longer ends it, `/robots.txt` itself is always allowed, and a path with a space or another unencoded character matches its encoded form. It also matches in linear time and stops reading at 2 MB. The tool is also tested with domutils 4.1.2, which no longer overflows the stack or slows to quadratic time on deeply nested pages, and with Playwright 1.65.2, the optional dependency behind `--render`. The ranges in `package.json` are unchanged.
