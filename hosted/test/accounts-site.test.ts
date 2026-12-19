/**
 * The website's account pages and Dodo Payments' webhook (issue #229) in Node, as the waitlist's
 * test drives its routes: the migrations' own tables in SQLite, Email Service and the rate limit in
 * memory, and a `fetch` stub that answers Turnstile and Dodo and records each request.
 */
import { DatabaseSync } from "node:sqlite";

import { Webhook } from "standardwebhooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sessionCookie } from "../src/accounts/session.ts";
import {
  accountById,
  accountForSignIn,
  applySubscription,
  linkCustomer,
} from "../src/accounts/store.ts";
import { accountRoute } from "../src/site/account-routes.ts";
import type { AccountSiteEnv } from "../src/site/account-routes.ts";
import { ACCOUNTS_SCHEMA } from "./helpers/accounts-schema.ts";
import { d1Of } from "./helpers/d1.ts";

const ORIGIN = "https://agentic-seo.org";
const KEY = "test-session-key";
const WEBHOOK_SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const POSTHOG = "https://posthog.test";
const PORTAL = "https://customer.dodopayments.com/session/test_1";
const CHECKOUT = "https://test.checkout.dodopayments.com/session/cks_test_1";

interface DodoCall {
  method: string;
  path: string;
  body: string;
}

let db: DatabaseSync;
let mails: string[];
let dodoCalls: DodoCall[];
let otherCalls: string[];
let dodoStatus: number;
let turnstilePasses: boolean;
let subscriptionStatus: string;

/** The customer's subscriptions, as `GET /subscriptions?customer_id=` lists them. */
let listed: { id: string; status: string }[];

/** A subscription as Dodo holds it. */
const held = (id: string, status: string) => ({
  subscription_id: id,
  status,
  customer: { customer_id: "cus_1" },
  metadata: {},
  previous_billing_date: "2026-12-01T00:00:00Z",
  next_billing_date: "2027-01-15T00:00:00Z",
  product_id: "pdt_premium",
});

const env = (overrides: Partial<AccountSiteEnv> = {}): AccountSiteEnv => ({
  ACCOUNTS: d1Of(db),
  EMAIL: {
    send: (message) => {
      if ("text" in message && message.text) {
        mails.push(message.text);
      }

      return Promise.resolve({ messageId: "id" });
    },
  },
  ACCOUNTS_FROM: "premium@rivi.software",
  SIGN_IN_CODES: { limit: () => Promise.resolve({ success: true }) },
  DODO_PAYMENTS_API_KEY: "key_123",
  DODO_PAYMENTS_WEBHOOK_KEY: WEBHOOK_SECRET,
  DODO_PAYMENTS_PRODUCT: "pdt_premium",
  DODO_PAYMENTS_ENVIRONMENT: "test_mode",
  TURNSTILE_SITE_KEY: "site-key",
  TURNSTILE_SECRET_KEY: "secret-key",
  POSTHOG_HOST: POSTHOG,
  ACCOUNT_SESSION_KEY: KEY,
  ...overrides,
});

const waiting: Promise<unknown>[] = [];
const CTX = { waitUntil: (promise: Promise<unknown>) => waiting.push(promise) };

/** Dodo's answer to each path the routes call. */
const dodoAnswer = (method: string, path: string): Response => {
  if (dodoStatus !== 200) {
    return Response.json({ message: "down" }, { status: 500 });
  }

  if (path === "/checkouts") {
    return Response.json({ checkout_url: CHECKOUT, session_id: "cks_1" });
  }

  if (path.endsWith("/customer-portal/session")) {
    return Response.json({ link: PORTAL });
  }

  if (method === "POST" && path === "/customers") {
    return Response.json({ customer_id: "cus_new" });
  }

  if (method === "GET" && path === "/subscriptions") {
    return Response.json({
      items: listed.map((each) => held(each.id, each.status)),
    });
  }

  if (method === "GET" && path === "/payments") {
    return Response.json({ items: [] });
  }

  // PATCH answers with the subscription as it now is.
  if (method === "PATCH" && path.startsWith("/subscriptions/")) {
    return Response.json(held("sub_1", "cancelled"));
  }

  if (path.startsWith("/subscriptions/")) {
    return Response.json(held("sub_1", subscriptionStatus));
  }

  return Response.json({ message: "unknown" }, { status: 404 });
};

const fakeFetch = async (
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> => {
  const request = new Request(input, init);
  const url = new URL(request.url);

  if (url.hostname === "challenges.cloudflare.com") {
    return Response.json({ success: turnstilePasses, action: "sign_in" });
  }

  if (url.hostname === "test.dodopayments.com") {
    dodoCalls.push({
      method: request.method,
      path: url.pathname,
      body: await request.text(),
    });

    return dodoAnswer(request.method, url.pathname);
  }

  otherCalls.push(request.url);

  return new Response(null, { status: 204 });
};

/** The answer of the account routes to a request for `path`. */
const route = async (
  path: string,
  init: RequestInit = {},
  overrides: Partial<AccountSiteEnv> = {}
): Promise<Response> => {
  const answer = accountRoute(
    new Request(`${ORIGIN}${path}`, init),
    env(overrides),
    CTX,
    path
  );

  if (!answer) {
    throw new Error(`the account pages have no route at ${path}`);
  }

  const response = await answer;
  await Promise.all(waiting.splice(0));

  return response;
};

/** A form as a browser on this site sends it. */
const post = (
  fields: Record<string, string> = {},
  headers: Record<string, string> = {}
): RequestInit => {
  const body = new URLSearchParams(fields).toString();

  return {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "content-length": String(body.length),
      origin: ORIGIN,
      ...headers,
    },
    body,
  };
};

/** The Cookie header that carries a session for `accountId`. */
const cookieFor = async (accountId: string): Promise<string> => {
  const cookie = await sessionCookie(accountId, KEY, Date.now());

  return cookie.split(";")[0] ?? "";
};

/** The code in the last email. */
const lastCode = (): string =>
  /\b(?<code>\d{6})\b/u.exec(mails.at(-1) ?? "")?.groups?.code ?? "";

/** The page's HTML at `path`. */
const pageText = async (
  path: string,
  init: RequestInit = {},
  overrides: Partial<AccountSiteEnv> = {}
): Promise<string> => {
  const response = await route(path, init, overrides);

  return await response.text();
};

const signedIn = async (
  fields: Record<string, string> = {}
): Promise<RequestInit> => {
  const account = await accountForSignIn(
    d1Of(db),
    "Ada@example.com",
    Date.now()
  );

  return post(fields, { cookie: await cookieFor(account.id) });
};

const accountRow = async () => {
  const account = await accountForSignIn(
    d1Of(db),
    "Ada@example.com",
    Date.now()
  );

  return account;
};

/** Gives the account a customer and a subscription in `status`, as the webhook would. */
const subscribe = async (accountId: string, status: string) => {
  await linkCustomer(d1Of(db), accountId, "cus_1");
  await applySubscription(d1Of(db), {
    accountId,
    customerId: "cus_1",
    subscriptionId: "sub_1",
    status,
    currentPeriodEnd: 1_800_000_000,
    eventAt: 100,
  });
};

/** A webhook as Dodo sends it, signed with `secret`, or with no signature's headers. */
const webhook = (body: string, secret: string | null): RequestInit => {
  if (secret === null) {
    return { method: "POST", body };
  }

  const now = new Date();

  return {
    method: "POST",
    headers: {
      "webhook-id": "msg_1",
      "webhook-timestamp": String(Math.floor(now.getTime() / 1000)),
      "webhook-signature": new Webhook(secret).sign("msg_1", now, body),
    },
    body,
  };
};

/** A webhook whose payload is older than the subscription Dodo holds, which the webhook reads. */
const subscriptionEvent = (): string =>
  JSON.stringify({
    business_id: "bus_1",
    type: "subscription.updated",
    timestamp: new Date().toISOString(),
    data: { ...held("sub_1", "on_hold"), payload_type: "Subscription" },
  });

describe("the account pages", () => {
  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec(ACCOUNTS_SCHEMA);
    mails = [];
    dodoCalls = [];
    otherCalls = [];
    dodoStatus = 200;
    listed = [];
    turnstilePasses = true;
    subscriptionStatus = "active";
    waiting.length = 0;
    vi.stubGlobal("fetch", fakeFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    db.close();
  });

  it("answers its own paths only", () => {
    expect(
      accountRoute(new Request(`${ORIGIN}/premium`), env(), CTX, "/premium")
    ).toBeNull();
    expect(
      accountRoute(new Request(`${ORIGIN}/accounts`), env(), CTX, "/accounts")
    ).toBeNull();
  });

  it("offers the sign-in form, with its Turnstile widget, to a visitor who is signed out", async () => {
    const form = await route("/account");

    expect(form.status).toBe(200);
    await expect(form.text()).resolves.toMatch(
      /action="\/account\/sign-in"[\s\S]*data-action="sign_in"/u
    );
  });

  it("emails a code and asks for it, with the address in a hidden field", async () => {
    const sent = await route(
      "/account/sign-in",
      post({ email: "Ada@Example.COM", "cf-turnstile-response": "token" })
    );

    expect(sent.status).toBe(200);
    await expect(sent.text()).resolves.toMatch(
      /action="\/account\/verify"[\s\S]*type="hidden" name="email" value="Ada@example\.com"/u
    );
    expect(lastCode()).toMatch(/^\d{6}$/u);
  });

  it("signs in with the emailed code and shows the address in a private part", async () => {
    await route(
      "/account/sign-in",
      post({ email: "Ada@Example.COM", "cf-turnstile-response": "token" })
    );

    const verified = await route(
      "/account/verify",
      post({ email: "Ada@example.com", code: lastCode() })
    );

    const cookie = verified.headers.get("set-cookie") ?? "";

    expect([verified.status, verified.headers.get("location")]).toStrictEqual([
      303,
      "/account",
    ]);
    expect(cookie).toMatch(/^__Host-account=acc_[\w-]+\.\d+\.[\w-]+;/u);

    const page = await route("/account", {
      headers: { cookie: cookie.split(";")[0] ?? "" },
    });

    expect(page.headers.get("cache-control")).toBe("private, no-store");
    await expect(page.text()).resolves.toMatch(
      /<[a-z]+ class="private"[^>]*>Ada@example\.com</u
    );
  });

  it("sends no code when the check that keeps bots out fails, or the form came from elsewhere", async () => {
    turnstilePasses = false;

    const bot = await route(
      "/account/sign-in",
      post({ email: "ada@example.com", "cf-turnstile-response": "x" })
    );

    turnstilePasses = true;

    const elsewhere = await route(
      "/account/sign-in",
      post(
        { email: "ada@example.com", "cf-turnstile-response": "x" },
        { origin: "https://evil.example" }
      )
    );

    expect([bot.status, elsewhere.status]).toStrictEqual([403, 403]);
    expect(mails).toStrictEqual([]);
  });

  it("shows the code form again with a notice for a wrong code, and sets no cookie", async () => {
    await route(
      "/account/sign-in",
      post({ email: "ada@example.com", "cf-turnstile-response": "token" })
    );

    const code = lastCode();
    const wrong = code === "000000" ? "000001" : "000000";

    const answer = await route(
      "/account/verify",
      post({ email: "ada@example.com", code: wrong })
    );

    const html = await answer.text();

    expect(answer.status).toBe(400);
    expect(answer.headers.get("set-cookie")).toBeNull();
    expect(html).toContain('action="/account/verify"');
    expect(html).toContain("That code is not right");
  });

  it("sends an active account to the portal, never to a second checkout", async () => {
    const account = await accountRow();
    await subscribe(account.id, "active");

    const answer = await route(
      "/account/checkout",
      post({}, { cookie: await cookieFor(account.id) })
    );

    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe(PORTAL);
    expect(dodoCalls.map((call) => call.path)).toStrictEqual([
      "/customers/cus_1/customer-portal/session",
    ]);
  });

  it("sends an on_hold account to the portal to fix its card, never to a second checkout", async () => {
    const account = await accountRow();
    await subscribe(account.id, "on_hold");

    const cookie = await cookieFor(account.id);
    const answer = await route("/account/checkout", post({}, { cookie }));
    const page = await pageText("/account", { headers: { cookie } });

    expect(answer.headers.get("location")).toBe(PORTAL);
    expect(page).not.toContain('action="/account/checkout"');
    expect(page).toContain('action="/account/portal"');
  });

  it("sends a free account to Dodo's Checkout for its own id", async () => {
    const init = await signedIn();
    const answer = await route("/account/checkout", init);

    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe(CHECKOUT);
    expect(dodoCalls.find((call) => call.path === "/checkouts")?.body).toMatch(
      /"account_id":"acc_/u
    );
  });

  it("keeps the Dodo customer a free account's first Subscribe makes", async () => {
    const account = await accountRow();

    await route(
      "/account/checkout",
      post({}, { cookie: await cookieFor(account.id) })
    );

    await expect(accountById(d1Of(db), account.id)).resolves.toMatchObject({
      customerId: "cus_new",
    });
  });

  it("sends an account whose subscription Dodo has but the webhook has not brought to the portal", async () => {
    const account = await accountRow();
    await linkCustomer(d1Of(db), account.id, "cus_1");
    listed = [{ id: "sub_1", status: "active" }];

    const answer = await route(
      "/account/checkout",
      post({}, { cookie: await cookieFor(account.id) })
    );

    expect(answer.headers.get("location")).toBe(PORTAL);
    expect(dodoCalls.map((call) => call.path)).not.toContain("/checkouts");
  });

  it("sends a visitor who is signed out back to the sign-in form, without asking Dodo", async () => {
    const answer = await route("/account/checkout", post());

    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/account");
    expect(dodoCalls).toStrictEqual([]);
  });

  it("keeps the account and says so when Dodo cannot cancel its subscription", async () => {
    const account = await accountRow();
    await subscribe(account.id, "active");
    dodoStatus = 500;

    const answer = await route(
      "/account/delete",
      post({ confirm: "yes" }, { cookie: await cookieFor(account.id) })
    );

    const html = await answer.text();

    expect(answer.status).toBe(503);
    expect(html).toContain("Payments are unavailable right now");
    expect(answer.headers.get("set-cookie")).toBeNull();
    await expect(accountById(d1Of(db), account.id)).resolves.not.toBeNull();
  });

  it("cancels the customer's subscription before deleting, when the webhook has not brought it yet", async () => {
    const account = await accountRow();
    await linkCustomer(d1Of(db), account.id, "cus_1");
    listed = [{ id: "sub_1", status: "active" }];

    const answer = await route(
      "/account/delete",
      post({ confirm: "yes" }, { cookie: await cookieFor(account.id) })
    );

    expect(answer.status).toBe(200);
    expect(dodoCalls).toContainEqual({
      body: '{"status":"cancelled"}',
      method: "PATCH",
      path: "/subscriptions/sub_1",
    });
    await expect(accountById(d1Of(db), account.id)).resolves.toBeNull();
  });

  it("deletes a free account, ends the session and says it is gone", async () => {
    const account = await accountRow();

    const answer = await route(
      "/account/delete",
      post({ confirm: "yes" }, { cookie: await cookieFor(account.id) })
    );

    expect(answer.status).toBe(200);
    await expect(answer.text()).resolves.toContain("Your account is deleted");
    expect(answer.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(dodoCalls).toStrictEqual([]);
    await expect(accountById(d1Of(db), account.id)).resolves.toBeNull();
  });

  it("deletes nothing without the box ticked, or from another site", async () => {
    const account = await accountRow();
    const cookie = await cookieFor(account.id);

    const unticked = await route("/account/delete", post({}, { cookie }));

    const elsewhere = await route(
      "/account/delete",
      post({ confirm: "yes" }, { cookie, origin: "https://evil.example" })
    );

    expect([unticked.status, elsewhere.status]).toStrictEqual([400, 403]);
    await expect(accountById(d1Of(db), account.id)).resolves.not.toBeNull();
  });

  it("signs out", async () => {
    const answer = await route("/account/sign-out", await signedIn());

    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/account");
    expect(answer.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("says payments are unavailable, with no Subscribe button, without Dodo's key", async () => {
    const init = await signedIn();

    const answer = await route(
      "/account",
      { headers: init.headers ?? {} },
      { DODO_PAYMENTS_API_KEY: undefined }
    );

    const html = await answer.text();

    expect(html).toContain("Payments are unavailable");
    expect(html).not.toContain('action="/account/checkout"');
  });

  it("says when payments are in test mode, and links the privacy policy", async () => {
    const init = await signedIn();

    const test = await pageText("/account", { headers: init.headers ?? {} });

    const live = await pageText(
      "/account",
      { headers: init.headers ?? {} },
      { DODO_PAYMENTS_ENVIRONMENT: "live_mode" }
    );

    expect(test).toContain("Payments are in test mode. No card is charged.");
    expect(test).toContain('action="/account/checkout"');
    expect(test).toContain("privacy-policy");
    expect(live).not.toContain("test mode");
  });

  it("lets its forms send to Dodo and sends this site's origin with them", async () => {
    const answer = await route("/account");
    const csp = answer.headers.get("content-security-policy") ?? "";

    expect(csp).toContain("form-action 'self' https://*.dodopayments.com");
    // A page with no referrer makes the browser send `Origin: null`, which fromThisSite refuses.
    expect(answer.headers.get("referrer-policy")).not.toBe("no-referrer");
  });

  it("offers no sign-in without the session key, and sends no code", async () => {
    const page = await route(
      "/account",
      {},
      { ACCOUNT_SESSION_KEY: undefined }
    );

    const sent = await route(
      "/account/sign-in",
      post({ email: "ada@example.com", "cf-turnstile-response": "token" }),
      { ACCOUNT_SESSION_KEY: undefined }
    );

    await expect(page.text()).resolves.not.toContain(
      'action="/account/sign-in"'
    );
    expect(sent.status).toBe(503);
    expect(mails).toStrictEqual([]);
  });

  it("takes only the methods each path answers", async () => {
    const get = await route("/account/checkout");
    const put = await route("/account", { method: "PUT" });

    expect([get.status, put.status]).toStrictEqual([405, 405]);
  });
});

describe("the Dodo Payments webhook", () => {
  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec(ACCOUNTS_SCHEMA);
    mails = [];
    dodoCalls = [];
    otherCalls = [];
    dodoStatus = 200;
    listed = [];
    subscriptionStatus = "active";
    waiting.length = 0;
    vi.stubGlobal("fetch", fakeFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    db.close();
  });

  it("answers 401 to a bad signature, and reports nothing", async () => {
    const body = subscriptionEvent();

    const bad = await route(
      "/api/dodo-payments",
      webhook(body, "whsec_dGhpcyBpcyBhbm90aGVyIHNlY3JldCBrZXk=")
    );

    const missing = await route("/api/dodo-payments", webhook(body, null));

    expect([bad.status, missing.status]).toStrictEqual([401, 401]);
    expect(dodoCalls).toStrictEqual([]);
    expect(otherCalls).toStrictEqual([]);
  });

  it("writes a subscription event to the account", async () => {
    const account = await accountRow();
    await linkCustomer(d1Of(db), account.id, "cus_1");

    const body = subscriptionEvent();

    const answer = await route(
      "/api/dodo-payments",
      webhook(body, WEBHOOK_SECRET)
    );

    expect(answer.status).toBe(200);
    await expect(accountById(d1Of(db), account.id)).resolves.toMatchObject({
      subscriptionId: "sub_1",
      subscriptionStatus: "active",
      currentPeriodEnd: Date.parse("2027-01-15T00:00:00Z") / 1000,
    });
  });

  it("answers 503 when Dodo cannot be read, so Dodo sends the webhook again", async () => {
    dodoStatus = 500;

    const body = subscriptionEvent();

    const answer = await route(
      "/api/dodo-payments",
      webhook(body, WEBHOOK_SECRET)
    );

    expect(answer.status).toBe(503);
    expect(otherCalls).toStrictEqual([]);
  });

  it("takes POST only", async () => {
    const answer = await route("/api/dodo-payments");

    expect(answer.status).toBe(405);
  });
});
