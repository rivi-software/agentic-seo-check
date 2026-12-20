/**
 * The website's Content-Security-Policy and security headers, which every page and file carries. A
 * module of its own, which imports only the analytics' host, so the website's edge middleware
 * (site/middleware.ts) can read it.
 */
import { POSTHOG_HOST } from "../../../src/telemetry/host.js";

/**
 * Scripts from this site and Turnstile only, and none inline: a report quotes the audited page,
 * and nothing in it may run. Styles are the page's own <style>. The pages send their analytics
 * (issue #57) to PostHog's managed proxy, the only place besides this site they connect to.
 */
const policy = (scripts: string): string =>
  [
    "default-src 'none'",
    `script-src ${scripts}`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "frame-src https://challenges.cloudflare.com",
    `connect-src 'self' ${POSTHOG_HOST}`,
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

const SCRIPTS = "'self' https://challenges.cloudflare.com";

export const SECURITY = {
  "content-security-policy": policy(SCRIPTS),
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};

/**
 * The headers of a page React renders (hosted/site/app/): the same, but for the scripts Next.js
 * writes into the page to start it, which carry `nonce`, made anew for each request. No other
 * inline script runs.
 */
export const pageSecurity = (nonce: string): typeof SECURITY => ({
  ...SECURITY,
  "content-security-policy": policy(`${SCRIPTS} 'nonce-${nonce}'`),
});
