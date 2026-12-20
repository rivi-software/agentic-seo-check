/**
 * Where events go: RIVI Software's managed reverse proxy, which PostHog runs and forwards to its EU
 * ingestion host. A host of our own is one that blockers of PostHog's domains leave alone. A module
 * of its own, which imports nothing, so the website's edge middleware can read it
 * (hosted/site/middleware.ts).
 */
export const POSTHOG_HOST = "https://g.rivi.software";
