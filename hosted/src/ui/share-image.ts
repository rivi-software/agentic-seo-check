/**
 * The share image of a shared result (issue #54), as the website's Worker serves it: resvg's
 * WebAssembly, which the Worker's bundler takes as a compiled module (the `.wasm?module` external
 * of site/next.config.ts), the card's fonts, which webpack inlines as data: URLs, and the card
 * itself (share-card.ts). Only the website's routes import this module: Node runs the pages' tests
 * and cannot import a .wasm or a font file, and the MCP server's Worker has no share links.
 */
import { initWasm } from "@resvg/resvg-wasm";

import geist400 from "../../assets/geist-400-ascii.ttf";
import geist500 from "../../assets/geist-500-ascii.ttf";
import geist600 from "../../assets/geist-600-ascii.ttf";
import geistMono400 from "../../assets/geist-mono-400-ascii.ttf";
import type { ShareResult } from "../site/share.js";
import { drawShareCard } from "./share-card.js";

/** The bytes of a font webpack wrote as a data: URL. */
const bytesOf = (dataUrl: string): Uint8Array =>
  Uint8Array.from(
    atob(dataUrl.slice(dataUrl.indexOf(",") + 1)),
    (char) => char.codePointAt(0) ?? 0
  );

const FONTS = [geist400, geist500, geist600, geistMono400].map(bytesOf);

/**
 * resvg, made ready on the first image an isolate draws rather than when it starts, so that a
 * Worker that serves no image never pays for it: the module is imported then too, which also keeps
 * Next.js's build, which loads each route in Node, from reading it. A start that failed is tried
 * again on the next image.
 */
let ready: Promise<void> | null = null;

const start = async (): Promise<void> => {
  try {
    const { default: resvg } =
      await import("@resvg/resvg-wasm/index_bg.wasm?module");

    await initWasm(resvg);
  } catch (error) {
    ready = null;
    throw error;
  }
};

/** The card of `result` as a PNG. */
export const shareImage = async (result: ShareResult): Promise<Uint8Array> => {
  ready ??= start();
  await ready;

  return drawShareCard(result, FONTS);
};
