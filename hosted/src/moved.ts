/**
 * The website's hostname before issue #168, and the answer that sends a request on to ORIGIN. A
 * module of its own, which imports only the brand's constants, so the website's edge middleware
 * (site/middleware.ts) can read it; limits.ts exports both too.
 */
import { WEBSITE_URL } from "../../src/brand.js";

/** The website's hostname before issue #168, which sends every request to ORIGIN. */
export const FORMER_SITE_HOST = "agentic-seo.rivi.software";

/**
 * `request` sent on to the same path and query on ORIGIN, or to `path` there: 301 for a GET or a
 * HEAD, which search engines read as a move, and 308 for anything else, which keeps a POST a POST.
 */
export const movedToOrigin = (request: Request, path?: string): Response => {
  const { pathname, search } = new URL(request.url);
  const read = request.method === "GET" || request.method === "HEAD";

  return new Response(null, {
    status: read ? 301 : 308,
    headers: { location: `${WEBSITE_URL}${path ?? pathname}${search}` },
  });
};
