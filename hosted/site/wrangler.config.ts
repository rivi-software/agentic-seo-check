/** The website's build settings, which cf hands to Wrangler (../shared-build.config.ts). */
import { defineWranglerConfig } from "wrangler/experimental-config";

import { sharedBuild } from "../shared-build.config.ts";

export default defineWranglerConfig({
  ...sharedBuild("site"),
  // The fonts of a shared result's image (src/ui/share-image.ts), bundled as their bytes; resvg,
  // which draws that image, as WebAssembly.
  rules: [
    { type: "Data", globs: ["**/*.ttf"], fallthrough: true },
    { type: "CompiledWasm", globs: ["**/*.wasm"], fallthrough: true },
  ],
  // `pnpm run site:dev` beside `pnpm run hosted:dev`, which serves the Durable Object on 8787.
  dev: { port: 8788 },
  types: { generate: true },
});
