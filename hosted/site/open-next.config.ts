/**
 * OpenNext's settings for the website, which Alchemy loads as it builds (../alchemy.run.ts). The
 * build writes the fixed files into public/ first (../scripts/assets.ts), then runs Next.js's with
 * webpack (next.config.ts says why). OpenNext runs the command from the repository's root, where the
 * lockfile is, and compiles this file for no platform in particular, so the paths are the root's. Pages render on each request, so the read-only cache of static assets is
 * all the app needs.
 */
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import type { OpenNextConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

export default {
  ...defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache }),
  buildCommand:
    "node hosted/scripts/assets.ts site/public && pnpm --dir hosted/site exec next build --webpack",
} satisfies OpenNextConfig;
