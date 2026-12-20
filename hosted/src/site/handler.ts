/**
 * The website at agentic-seo.org (issue #39), a Next.js app (hosted/site/) that Alchemy deploys as
 * the Worker agentic-seo-check-site, beside the MCP server's, which takes its own paths on the same
 * hostname (issue #168). The two share their limits: the same rate limiting namespaces, and the MCP
 * Worker's HostedState object for the day's counts. This is the answer to every request the app
 * has no React page for.
 */
import { onCaughtError } from "../../../src/core/errors.js";
import { hearCaughtError, inRequest, reportError } from "../analytics.js";
import type { ErrorRoute } from "../analytics.js";
import type { SiteEnv } from "./audit.js";
import { siteRoute } from "./routes.js";
import { RULES_PREFIX } from "./rule-info.js";
import { secretPathName } from "./secret-paths.js";

// The errors the core catches in the form's audits reach error tracking, with their run (issue #96).
onCaughtError(hearCaughtError);

/**
 * The paths an error's event may name (issue #60); any other is `other`. The fixed files are static
 * assets, which never reach this Worker (scripts/assets.ts).
 */
const KNOWN_PATHS = new Set([
  "/",
  "/audit",
  "/api/share",
  "/premium",
  "/account",
  "/account/sign-in",
  "/account/verify",
  "/account/checkout",
  "/account/portal",
  "/account/delete",
  "/account/sign-out",
  "/api/dodo-payments",
  "/rules",
  "/robots.txt",
  "/sitemap.xml",
  "/llms.txt",
]);

/** Where a request went, as an error's event names it: never its address, nor a share link's result. */
export const errorRoute = (request: Request): ErrorRoute => {
  const { pathname } = new URL(request.url);

  const secret = secretPathName(pathname);

  if (secret) {
    return `website:${secret}`;
  }

  if (pathname.startsWith(RULES_PREFIX)) {
    return "website:/rules/:rule";
  }

  return `website:${KNOWN_PATHS.has(pathname) ? pathname : "other"}`;
};

/**
 * The answer to a request the router serves (routes.ts): the Next.js app's route handler hands every
 * path it has no page for here (site/app/[...path]/route.ts). An error is reported, as the Worker's
 * own handler did, and answered with a 500.
 */
export const answerSite = async (
  request: Request,
  env: SiteEnv,
  ctx: Pick<ExecutionContext, "waitUntil">
): Promise<Response> => {
  try {
    return await inRequest({ env, ctx, route: errorRoute(request) }, () =>
      siteRoute(request, env, ctx)
    );
  } catch (error) {
    // Workers Logs keep errors only: the message, never the request's body or headers.
    console.error(
      `Request failed: ${error instanceof Error ? error.message : String(error)}`
    );
    void reportError(env, ctx, error, errorRoute(request), {
      handled: false,
    });

    return new Response("Something went wrong on the website.\n", {
      status: 500,
    });
  }
};
