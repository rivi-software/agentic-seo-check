/**
 * Every path the website has no React page for: the form's answer at /audit, the share links and
 * shared reports, the waitlist, the accounts, Dodo Payments' webhook, robots.txt, the sitemap,
 * llms.txt and the 404 page. The router of src/site/routes.ts answers them, with the methods each
 * takes, as the website's Worker did before Next.js (issue #39); the Worker's tests drive it.
 */
import { answerSite } from "../../../src/site/handler.js";
import { website } from "../../lib/cloudflare.js";

const answer = (request: Request): Promise<Response> => {
  const { env, ctx } = website();

  return answerSite(request, env, ctx);
};

export {
  answer as DELETE,
  answer as GET,
  answer as HEAD,
  answer as OPTIONS,
  answer as PATCH,
  answer as POST,
  answer as PUT,
};
