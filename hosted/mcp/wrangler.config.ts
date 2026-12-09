/** The MCP server's build settings, which cf hands to Wrangler (../shared-build.config.ts). */
import { defineWranglerConfig } from "wrangler/experimental-config";

import { sharedBuild } from "../shared-build.config.ts";

export default defineWranglerConfig({
  ...sharedBuild("mcp"),
  // The hostname `hosted:dev` gives every request. Wrangler would take the first route's, and cf
  // lists the custom domains, the former hostnames that redirect, before the routes.
  dev: { host: "agentic-seo.org" },
  types: { generate: true },
});
