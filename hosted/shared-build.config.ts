/**
 * The build settings both Workers share, which cf hands to Wrangler, its bundler here, through each
 * Worker's wrangler.config.ts. Paths are relative to the Worker's directory, ../mcp/ or ../site/.
 */
import { mkdirSync } from "node:fs";

import { defines } from "./scripts/defines.ts";
import type { Worker } from "./scripts/defines.ts";

/** The website's fixed files, which scripts/assets.ts writes (issue #202). */
const ASSETS = new URL(".generated/assets/", import.meta.url);

// Wrangler checks that the assets directory exists before it runs the build command that fills
// it, so a fresh checkout's first build would fail without this.
mkdirSync(ASSETS, { recursive: true });

export const sharedBuild = (worker: Worker) => ({
  // The npm package's version and the rate limits, which the pages and the refusals state.
  define: defines(worker),
  // The optional packages behind rendering and Lighthouse, which the hosted Workers leave out: each
  // import gets a module that fails to load, as a missing package does.
  alias: {
    playwright: "../src/unavailable.ts",
    lighthouse: "../src/unavailable.ts",
    "lighthouse/core/config/desktop-config.js": "../src/unavailable.ts",
    "chrome-launcher": "../src/unavailable.ts",
  },
  sendMetrics: false,
  // Writes the website's fixed files into .generated/assets/ (scripts/assets.ts): the pages'
  // script and fonts, the favicon, the share images, posthog-js and its recorder, and pdfmake with
  // a report's PDF fonts.
  build: { command: "node scripts/assets.ts", cwd: ".." },
  assetsDirectory: "../.generated/assets",
});
