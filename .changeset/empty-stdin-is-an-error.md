---
"@rivi-software/agentic-seo-check": patch
---

`audit -` and `aeo -` fail with exit code 2 when nothing, or only whitespace, is piped to them, and say so. Before, they audited an empty page: the SEO audit scored it 41 and the AEO audit 100, so a build or a `curl` that wrote nothing looked like a result. In the library, `auditTarget` and `auditAeoTarget` reject an empty `stdinHtml` the same way.
