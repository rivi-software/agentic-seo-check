/**
 * What runs before every page of the website, in the edge runtime, which OpenNext supports (it
 * calls Next.js 16's Node.js proxy experimental):
 *
 * - The hostname before issue #168 sends every request to agentic-seo.org, so links, share links
 *   and search results keep working.
 * - A React page gets the Content-Security-Policy of every page (src/site/security.ts) with a nonce
 *   of its own, which Next.js puts on the scripts it writes into the page: no other inline script
 *   runs, though a page quotes what an audited site wrote. The routes' answers carry their own
 *   headers.
 *
 * It imports only modules that import next to nothing, so the edge bundle stays small.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { FORMER_SITE_HOST, movedToOrigin } from "../src/moved.js";
import { pageSecurity } from "../src/site/security.js";

/**
 * The paths React renders (app/): the homepage, the rules and a rule's page, with a trailing slash
 * too, since Next.js serves those pages there (skipTrailingSlashRedirect in next.config.ts).
 */
const PAGE = /^\/(?:rules(?:\/[^/]+)?\/?)?$/u;

export const middleware = (request: NextRequest): Response => {
  if (request.nextUrl.hostname === FORMER_SITE_HOST) {
    return movedToOrigin(request);
  }

  if (!PAGE.test(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  const nonce = btoa(crypto.randomUUID());
  const security = pageSecurity(nonce);

  // Next.js reads the nonce from the policy on the request it renders.
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", security["content-security-policy"]);

  const response = NextResponse.next({ request: { headers } });

  for (const [name, value] of Object.entries(security)) {
    response.headers.set(name, value);
  }

  return response;
};

export const config = {
  // Next.js's own files are static assets, served before the Worker runs.
  matcher: ["/((?!_next/).*)"],
};
