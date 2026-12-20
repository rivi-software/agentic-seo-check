/**
 * The frame of every page of the website (issue #39): the frame it shares with the MCP server's
 * pages (ui/frame.ts), whose header offers the hosted MCP server.
 */
import { MCP_URL, SITE_ORIGIN } from "../limits.js";
import { frame } from "../ui/frame.js";
import type { FramePage, Host } from "../ui/frame.js";
import { SITE_CARD } from "../ui/og.js";

export { SITE_ORIGIN } from "../limits.js";

export { NPM_URL, publisher } from "../ui/frame.js";

/** The hosted MCP server's own page, which says how to add it to an assistant. */
export const HOSTED_PAGE = MCP_URL;

export type SitePage = FramePage;

/** The website's hostname, as the frame takes it: the header's button and the share image. */
export const SITE_HOST: Host = {
  origin: SITE_ORIGIN,
  action: { href: `${HOSTED_PAGE}#add`, label: "Add to your assistant" },
  card: SITE_CARD,
};

export const layout = (page: SitePage): string => frame(SITE_HOST, page);
