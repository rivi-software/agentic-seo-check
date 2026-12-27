import { cap, findingEntity } from "./rules/rule.js";
import { pageScore } from "./score.js";
import { countFindings } from "./types.js";
import type { Finding, SeverityCounts } from "./types.js";

/** A page of a site's audit. */
interface SitePage {
  /** The page's address, as its findings have it. */
  url: string;
  /** Clicks from the start page; negative when nothing links to the page. */
  depth: number;
  audit: { findings: Finding[]; counts: SeverityCounts; score: number };
  /** Where the findings left out go: still on the page, so a re-check does not call them fixed. */
  hidden: Finding[];
}

const clicks = ({ depth }: SitePage): number =>
  depth < 0 ? Number.MAX_SAFE_INTEGER : depth;

/**
 * Leaves what a site's pages repeat of one organization or person (`FindingExtras.entity`) to the
 * page nearest the start. A layout or an author box puts its markup on every page, and one report
 * is enough. The finding that stays gets the number of `pages` with it and the others' URLs,
 * `alsoOn`, in its evidence. `pages` come in the crawl's order, which is the same on every run.
 */
export const reportEntitiesOnce = (pages: readonly SitePage[]): void => {
  const first = new Map<
    string,
    { url: string; findings: Finding[]; alsoOn: Set<string> }
  >();

  for (const { url, audit, hidden } of pages.toSorted(
    (a, b) => clicks(a) - clicks(b)
  )) {
    const shown: Finding[] = [];

    for (const f of audit.findings) {
      const entity = findingEntity(f);
      const key = `${f.rule} ${entity}`;
      const seen = first.get(key);

      if (entity !== undefined && seen && seen.url !== url) {
        seen.alsoOn.add(url);
        hidden.push(f);
        continue;
      }

      shown.push(f);

      if (seen) {
        seen.findings.push(f);
      } else if (entity !== undefined) {
        first.set(key, { url, findings: [f], alsoOn: new Set() });
      }
    }

    if (shown.length < audit.findings.length) {
      audit.findings = shown;
      audit.counts = countFindings(shown);
      audit.score = pageScore(audit.counts);
    }
  }

  for (const { findings, alsoOn } of first.values()) {
    if (alsoOn.size > 0) {
      const others = { pages: alsoOn.size + 1, alsoOn: cap([...alsoOn]) };

      for (const f of findings) {
        f.evidence = { ...f.evidence, ...others };
      }
    }
  }
};
