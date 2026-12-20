/**
 * The frame of a React page of the website: the same header, footer and cookie banner as every
 * other page (src/ui/frame.ts, which the MCP server's pages and the form's answers use), and the
 * head a search engine reads, as Next.js's metadata. The markup inside the header, the main and the
 * footer is the frame's own HTML, so the two cannot drift; React renders the elements around it.
 */
import type { Metadata } from "next";

import { PRODUCT_NAME } from "../../../src/brand.js";
import { SITE_HOST } from "../../src/site/layout.js";
import type { SitePage } from "../../src/site/layout.js";
import {
  footerInner,
  headerInner,
  pageImage,
  pageUrl,
  structuredData,
  X_ACCOUNT,
} from "../../src/ui/frame.js";
import { OG_IMAGE } from "../../src/ui/og.js";

/** The head of `page`: its title, description, canonical address and share card. */
export const metadataOf = (page: SitePage): Metadata => {
  const url = pageUrl(SITE_HOST, page);
  const image = pageImage(SITE_HOST, page);

  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: url },
    ...(page.noindex ? { robots: { index: false } } : null),
    openGraph: {
      type: "website",
      siteName: PRODUCT_NAME,
      title: page.title,
      description: page.description,
      url,
      images: [
        {
          url: image.url,
          type: "image/png",
          width: OG_IMAGE.width,
          height: OG_IMAGE.height,
          alt: image.alt,
        },
      ],
    },
    twitter: { card: "summary_large_image", site: `@${X_ACCOUNT}` },
  };
};

/**
 * The page's body in the frame. `page.body` is the HTML its builder wrote, every value from
 * outside escaped (src/site/html.ts); the Content-Security-Policy runs no script it could hold.
 */
export const SiteFrame = ({ page }: { page: SitePage }) => (
  <>
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: structuredData(SITE_HOST, page) }}
    />
    {page.style ? (
      <style href={`page-${page.path}`} precedence="page">
        {page.style}
      </style>
    ) : null}
    {page.turnstile ? (
      <script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js"
        async
        defer
      />
    ) : null}
    <a className="skip-link" href="#main">
      Skip to content
    </a>
    <header
      className="site-header"
      dangerouslySetInnerHTML={{
        __html: headerInner(SITE_HOST, pageUrl(SITE_HOST, page)),
      }}
    />
    <main
      id="main"
      tabIndex={-1}
      dangerouslySetInnerHTML={{ __html: page.body }}
    />
    <footer
      className="site-footer"
      dangerouslySetInnerHTML={{ __html: footerInner(SITE_HOST) }}
    />
  </>
);
