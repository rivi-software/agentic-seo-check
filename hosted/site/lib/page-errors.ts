/**
 * Sends an error a React page throws to error tracking (issue #60), under the route name the
 * router's pages use (errorRoute in src/site/handler.ts): `website:/`, `website:/rules` or
 * `website:/rules/:rule`. instrumentation.ts calls it in Node.js's runtime only.
 */
import { reportError } from "../../src/analytics.js";
import { errorRoute } from "../../src/site/handler.js";
import { SITE_ORIGIN } from "../../src/site/layout.js";
import { website } from "./cloudflare.js";

export const reportPageError = async (
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a thrown value is unknown until exceptions.ts reads it
  thrown: unknown,
  path: string
): Promise<void> => {
  const { env, ctx } = website();

  // Only the path: errorRoute names a known one and never the address.
  const route = errorRoute(new Request(new URL(path, SITE_ORIGIN)));

  await reportError(env, ctx, thrown, route, { handled: false });
};
