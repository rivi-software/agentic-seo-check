/**
 * What `cf workers types` cannot infer from mcp/cloudflare.config.ts, whose entrypoint is a path:
 * the classes behind the Durable Object and the Workflow (the config stays loadable in plain Node,
 * which a `cf-worker` import of the entrypoint is not). src/site/modules.d.ts declares the modules
 * Wrangler bundles by rule.
 */
import type { CrawlParams } from "./crawls.ts";
import type { HostedState } from "./state.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      STATE: DurableObjectNamespace<HostedState>;
      CRAWLS: Workflow<CrawlParams>;
    }
  }
}
