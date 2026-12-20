/**
 * How the website answers with a page or a file: its Content-Security-Policy and security headers,
 * and the cache headers of a page at an address it keeps (fresh.ts). The router (routes.ts) and
 * the waitlist's routes (waitlist-routes.ts) answer through it.
 */
import { freshResponse } from "../fresh.js";
import { SECURITY } from "./security.js";

export const HTML = "text/html; charset=utf-8";

export { pageSecurity, SECURITY } from "./security.js";

/** A page or a file at an address it keeps from deploy to deploy, which browsers ask for again. */
export const file = (
  request: Request,
  body: string,
  contentType: string,
  status = 200
): Promise<Response> =>
  freshResponse(
    request,
    body,
    { "content-type": contentType, ...SECURITY },
    status
  );

/** The answer to a method a path does not take. */
export const methodNotAllowed = (allow: string): Response =>
  new Response("Method not allowed.\n", { status: 405, headers: { allow } });

/**
 * A page whose address holds a secret (a shared report, a waitlist link): it sends no referrer, so
 * a link on it does not hand the address on, and it is never cached or indexed.
 */
export const secretPage = (
  request: Request,
  body: string,
  status = 200
): Response =>
  new Response(request.method === "HEAD" ? null : body, {
    status,
    headers: {
      "content-type": HTML,
      ...SECURITY,
      "referrer-policy": "no-referrer",
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
