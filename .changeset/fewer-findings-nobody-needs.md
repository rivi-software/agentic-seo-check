---
"@rivi-software/agentic-seo-check": minor
---

Fewer findings that ask for work nobody needs, from a user's first audit of their site:

- `content.thin`, `h1.missing` and `canonical.missing` stay quiet on a page whose own `<meta name="robots">` says `noindex`, such as a login page. Before, `content.thin` advised noindex and went on firing after it was set. A noindex in the `X-Robots-Tag` header alone changes nothing, since preview hosts send it with every page.
- `content.thin` leaves out pages marked up as a listing (`CollectionPage`, `SearchResultsPage` or a gallery), whose job is to lead to others.
- `structured-data.missing-recommended` no longer asks an `Offer` for `priceValidUntil`. Google recommends it only where it applies, and a date made up to fill it can hide the result once it passes.
- `structured-data.missing-recommended` and `aeo.entity-same-as-missing` report what an organization or person lacks once in the audit of a site, not on every page that repeats the markup. The finding is on the first page, and its evidence has the number of `pages` and the others' URLs in `alsoOn`. A re-check counts the repeats of an earlier audit as `notChecked`, never as fixed.
- `structured-data.retired-type` says plainly to keep `FAQPage` and `HowTo` markup that matches the page.
- `h1.missing` on a page that runs scripts points to `--render`, which tells whether JavaScript adds the heading.
