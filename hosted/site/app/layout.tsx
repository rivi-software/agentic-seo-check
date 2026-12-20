/**
 * The document every React page of the website shares: the stylesheet, the fonts each page
 * preloads, the pages' script and the cookie banner, as src/ui/frame.ts writes them for the pages
 * the router answers. A page puts its own frame inside (lib/frame.tsx).
 */
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { CONSENT_INNER } from "../../src/ui/frame.js";
import { FONT_PATHS, STYLE } from "../../src/ui/style.js";

export const metadata: Metadata = {
  icons: { icon: { url: "/favicon.svg", type: "image/svg+xml" } },
};

export const viewport: Viewport = { themeColor: "#08090a" };

/**
 * Every page renders on each request, never ahead: the Content-Security-Policy's nonce
 * (../middleware.ts) is new on each, and Next.js puts it on its scripts only as it renders.
 */
export const dynamic = "force-dynamic";

const RootLayout = ({ children }: { children: ReactNode }) => (
  <html lang="en">
    <head>
      {/* Every page opens with a heading in Bricolage Grotesque over copy in Geist: without the
          preloads, the heading would paint in Geist and then reflow. */}
      <link
        rel="preload"
        href={FONT_PATHS.display}
        as="font"
        type="font/woff2"
        crossOrigin=""
      />
      <link
        rel="preload"
        href={FONT_PATHS.sans}
        as="font"
        type="font/woff2"
        crossOrigin=""
      />
      <style
        // The site's own stylesheet (src/ui/style.ts): no text from outside.
        dangerouslySetInnerHTML={{ __html: STYLE }}
      />
      <script src="/site.js" defer />
    </head>
    <body>
      {children}
      {/* The cookie banner (issue #57), hidden until site.js shows it. */}
      <section
        className="consent"
        id="consent"
        aria-labelledby="consent-title"
        hidden
        dangerouslySetInnerHTML={{ __html: CONSENT_INNER }}
      />
    </body>
  </html>
);

export default RootLayout;
