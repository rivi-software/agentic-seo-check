/**
 * The homepage with the audit form (issue #39). The form posts to /audit, which the route handler
 * answers with this page and the report (src/site/routes.ts); a GET never audits, and `?url=` only
 * fills the field.
 */
import type { Metadata } from "next";

import { formCrawls, formOpen, MAX_URL_CHARS } from "../../src/site/audit.js";
import { homeView } from "../../src/site/home.js";
import { SITE_ORIGIN } from "../../src/site/layout.js";
import { productHuntUpvotes } from "../../src/ui/product-hunt.js";
import { website } from "../lib/cloudflare.js";
import { metadataOf, SiteFrame } from "../lib/frame.js";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const view = async ({ searchParams }: Props) => {
  const { env, ctx } = website();
  const { url } = await searchParams;

  const upvotes = await productHuntUpvotes(new Request(`${SITE_ORIGIN}/`), ctx);

  return homeView({
    open: formOpen(env),
    crawls: formCrawls(env),
    siteKey: env.TURNSTILE_SITE_KEY,
    url: [url].flat()[0]?.slice(0, MAX_URL_CHARS),
    upvotes,
  });
};

export const generateMetadata = async (props: Props): Promise<Metadata> =>
  metadataOf(await view(props));

const HomePage = async (props: Props) => <SiteFrame page={await view(props)} />;

export default HomePage;
