/**
 * The Worker's bindings and its execution context, in a page or a route handler: OpenNext hands
 * them over through getCloudflareContext(). The types are the website's own (src/site/audit.ts),
 * which the Worker's tests in Node use too.
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";

import { onCaughtError } from "../../../src/core/errors.js";
import { hearCaughtError } from "../../src/analytics.js";
import type { SiteEnv } from "../../src/site/audit.js";

// The errors the core catches in the form's audits reach error tracking, with their run (issue #96).
onCaughtError(hearCaughtError);

declare global {
  /** The bindings OpenNext hands over: alchemy.run.ts binds every one SiteEnv names. */
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type -- OpenNext types its env as this global interface, which only declaration merging extends
  interface CloudflareEnv extends SiteEnv {}
}

export interface Website {
  env: SiteEnv;
  ctx: ExecutionContext;
}

export const website = (): Website => {
  const { env, ctx } = getCloudflareContext();

  return { env, ctx };
};
