/**
 * Dodo Payments (issue #229) in Node: the webhook's signature, the webhooks it applies to the real
 * migrations in SQLite, and the API calls, against a `fetch` stub that records each request.
 */
import { DatabaseSync } from "node:sqlite";

import { Webhook } from "standardwebhooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyDodoEvent,
  BillingUnavailableError,
  billingOpen,
  cancelAndRefund,
  checkoutUrl,
  liveMode,
  portalUrl,
  verifyDodoSignature,
} from "../src/accounts/dodo.ts";
import type { DodoEnv } from "../src/accounts/dodo.ts";
import { accountById, accountForSignIn } from "../src/accounts/store.ts";
import type { Account } from "../src/accounts/store.ts";
import { ACCOUNTS_SCHEMA } from "./helpers/accounts-schema.ts";
import { d1Of } from "./helpers/d1.ts";

const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const ORIGIN = "https://agentic-seo.org";

const ENV: DodoEnv = {
  DODO_PAYMENTS_API_KEY: "key_123",
  DODO_PAYMENTS_ENVIRONMENT: "test_mode",
  DODO_PAYMENTS_PRODUCT: "pdt_premium",
  DODO_PAYMENTS_WEBHOOK_KEY: SECRET,
};

/** The paid period: December 2026, 31 days. */
const PERIOD_START = "2026-12-01T00:00:00Z";
const PERIOD_END = "2027-01-01T00:00:00Z";
const PERIOD_END_SECONDS = Date.parse(PERIOD_END) / 1000;

/** Half the period gone: 15.5 days of 31. */
const HALFWAY = Date.parse("2026-12-16T12:00:00Z");

interface Sent {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}

/** A body Dodo answers with. */
type DodoJson = string | number | boolean | null | DodoJson[] | DodoObject;

/** An object in a body Dodo answers with: a subscription, a payment, a list. */
interface DodoObject {
  [key: string]: DodoJson;
}

type Answer = (request: Sent) => Response;

const reply = (body: DodoJson, status = 200): Response =>
  Response.json(body, { status });

const failing =
  (status: number): Answer =>
  () =>
    reply({ message: "Dodo failed" }, status);

const missing: Answer = failing(404);

const empty: Answer = () => reply({});

const routesOf = (sent: Sent[]): string[] =>
  sent.map((request) => `${request.method} ${request.path}`);

const account = (fields: Partial<Account> = {}): Account => ({
  billingEventAt: null,
  currentPeriodEnd: null,
  customerId: null,
  email: "ada@example.com",
  id: "acc_1",
  subscriptionId: null,
  subscriptionStatus: null,
  ...fields,
});

/** A subscription as Dodo holds it. */
const subscription = (
  id: string,
  status: string,
  metadata: Record<string, string> = {},
  fields: Record<string, DodoJson> = {}
): DodoObject => ({
  cancelled_at: null,
  customer: { customer_id: "cus_1", email: "ada@example.com" },
  metadata,
  next_billing_date: PERIOD_END,
  previous_billing_date: PERIOD_START,
  product_id: "pdt_premium",
  status,
  subscription_id: id,
  ...fields,
});

/** The customer's subscriptions as `GET /subscriptions?customer_id=` lists them. */
const listing =
  (...subscriptions: DodoJson[]): Answer =>
  () =>
    reply({ items: subscriptions });

/** Dodo holds `held` for the customer, and lists it beside `others`. */
const dodoHolds =
  (held: DodoObject, ...others: DodoObject[]): Answer =>
  (request) =>
    request.path === "/subscriptions"
      ? reply({ items: [held, ...others] })
      : reply(held);

const PAYMENT = {
  created_at: "2026-12-01T00:00:05Z",
  currency: "EUR",
  payment_id: "pay_1",
  total_amount: 2000,
};

/** Dodo as it answers an active sub_1, paid 2000 for December, canceled halfway through. */
const dodoAnswers =
  (overrides: Record<string, Answer> = {}): Answer =>
  (request) => {
    const route = `${request.method} ${request.path}`;
    const override = overrides[route];

    if (override !== undefined) {
      return override(request);
    }

    switch (route) {
      case "GET /subscriptions": {
        return listing(subscription("sub_1", "active"))(request);
      }

      // PATCH answers with the subscription as it now is.
      case "PATCH /subscriptions/sub_1":
      case "GET /subscriptions/sub_1": {
        return reply(
          subscription(
            "sub_1",
            "cancelled",
            { refund_payment: "pay_1" },
            { cancelled_at: new Date(HALFWAY).toISOString() }
          )
        );
      }

      case "GET /payments": {
        return reply({
          items: [
            // Last period's, which this period's refund leaves alone.
            {
              ...PAYMENT,
              created_at: "2026-11-01T00:00:05Z",
              payment_id: "pay_0",
            },
            PAYMENT,
          ],
        });
      }

      case "GET /payments/pay_1": {
        return reply(PAYMENT);
      }

      case "GET /payments/pay_1/line-items": {
        return reply({
          currency: "EUR",
          items: [
            {
              amount: 1653,
              items_id: "pdt_premium",
              refundable_amount: 2000,
              tax: 347,
            },
          ],
          partial_refund_allowed: true,
        });
      }

      case "GET /refunds": {
        return reply({ items: [] });
      }

      case "POST /refunds": {
        return reply({ refund_id: "ref_1" });
      }

      default: {
        return reply({ subscription_id: "sub_1" });
      }
    }
  };

/** A request sent to `route` ("GET /refunds"), the first. */
const sentTo = (all: Sent[], route: string): Sent | undefined =>
  all.find((request) => `${request.method} ${request.path}` === route);

/** A database with the real migrations, as D1 runs them. */
const migrated = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");

  db.exec(ACCOUNTS_SCHEMA);

  return db;
};

/** A subscription webhook as Dodo sends it; its payload may be older than the subscription. */
const event = (
  type: string,
  timestamp: string,
  status = "active"
): DodoJson => ({
  business_id: "bus_1",
  data: { ...subscription("sub_1", status), payload_type: "Subscription" },
  timestamp,
  type,
});

/** A webhook as Dodo signs it, with its headers. */
const signed = (body: string, at = new Date(), secret = SECRET): Headers => {
  const id = "msg_1";

  return new Headers({
    "webhook-id": id,
    "webhook-signature": new Webhook(secret).sign(id, at, body),
    "webhook-timestamp": String(Math.floor(at.getTime() / 1000)),
  });
};

describe("dodo payments", () => {
  let sent: Sent[] = [];
  let answer: Answer = empty;

  beforeEach(() => {
    sent = [];
    answer = empty;
    vi.stubGlobal(
      "fetch",
      (
        input: string | URL | Request,
        init?: RequestInit
      ): Promise<Response> => {
        const url = new URL(String(input));
        const raw = init?.body;

        const request: Sent = {
          body:
            raw === undefined || raw === null
              ? undefined
              : JSON.parse(String(raw)),
          headers: new Headers(init?.headers),
          method: init?.method ?? "GET",
          path: url.pathname,
          query: url.searchParams,
        };

        sent.push(request);

        return Promise.resolve(answer(request));
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe(billingOpen, () => {
    it("is open only with the key, the webhook secret and the product", () => {
      expect(billingOpen(ENV)).toBeTruthy();
      expect(billingOpen({ ...ENV, DODO_PAYMENTS_PRODUCT: "" })).toBeFalsy();
      expect(
        billingOpen({ ...ENV, DODO_PAYMENTS_API_KEY: undefined })
      ).toBeFalsy();
      expect(
        billingOpen({ ...ENV, DODO_PAYMENTS_WEBHOOK_KEY: undefined })
      ).toBeFalsy();
    });
  });

  describe(liveMode, () => {
    it("is live only when live_mode is named", () => {
      expect(liveMode({ DODO_PAYMENTS_ENVIRONMENT: "live_mode" })).toBeTruthy();
      expect(liveMode({ DODO_PAYMENTS_ENVIRONMENT: "test_mode" })).toBeFalsy();
      expect(liveMode({ DODO_PAYMENTS_ENVIRONMENT: "live" })).toBeFalsy();
      expect(liveMode({})).toBeFalsy();
    });

    it("calls the test API in test mode and the live API in live mode", async () => {
      answer = () => reply({ link: "https://customer.dodopayments.com/x" });
      const urls: string[] = [];
      const recorded = globalThis.fetch;

      vi.stubGlobal(
        "fetch",
        (input: string | URL | Request, init?: RequestInit) => {
          urls.push(new URL(String(input)).origin);

          return recorded(input, init);
        }
      );

      const customer = account({ customerId: "cus_1" });

      await portalUrl(ENV, customer, ORIGIN);
      await portalUrl(
        { ...ENV, DODO_PAYMENTS_ENVIRONMENT: "live_mode" },
        customer,
        ORIGIN
      );

      expect(urls).toStrictEqual([
        "https://test.dodopayments.com",
        "https://live.dodopayments.com",
      ]);
    });
  });

  describe(verifyDodoSignature, () => {
    const body =
      '{"type":"subscription.active","data":{"subscription_id":"sub_1"}}';

    it("accepts a webhook signed with the secret now", () => {
      expect(verifyDodoSignature(body, signed(body), SECRET)).toBeTruthy();
    });

    it("refuses a body with one byte changed", () => {
      expect(
        verifyDodoSignature(
          body.replace("sub_1", "sub_2"),
          signed(body),
          SECRET
        )
      ).toBeFalsy();
    });

    it("refuses a signature older than five minutes", () => {
      const old = new Date(Date.now() - 301_000);

      expect(verifyDodoSignature(body, signed(body, old), SECRET)).toBeFalsy();
    });

    it("refuses a signature made with another secret", () => {
      const other = "whsec_dGhpcyBpcyBhbm90aGVyIHNlY3JldCBrZXk=";

      expect(
        verifyDodoSignature(body, signed(body, new Date(), other), SECRET)
      ).toBeFalsy();
    });

    it("refuses a request without the headers, or without a secret", () => {
      expect(verifyDodoSignature(body, new Headers(), SECRET)).toBeFalsy();
      expect(verifyDodoSignature(body, signed(body), "")).toBeFalsy();
    });
  });

  describe(checkoutUrl, () => {
    let db: DatabaseSync;
    let free: Account;

    const CHECKOUT = "https://test.checkout.dodopayments.com/session/cks_1";
    const PORTAL = "https://customer.dodopayments.com/session/1";

    /** Dodo for a customer with the subscriptions `listed`. */
    const checkoutAnswers =
      (listed: Answer = listing()): Answer =>
      (request) => {
        const route = `${request.method} ${request.path}`;

        if (route === "POST /customers") {
          return reply({ customer_id: "cus_new" });
        }

        if (route === "GET /subscriptions") {
          return listed(request);
        }

        if (request.path.endsWith("/customer-portal/session")) {
          return reply({ link: PORTAL });
        }

        return reply({ checkout_url: CHECKOUT, session_id: "cks_1" });
      };

    beforeEach(async () => {
      db = migrated();
      free = await accountForSignIn(d1Of(db), "ada@example.com", Date.now());
      answer = checkoutAnswers();
    });

    it("makes the account's customer and links it before the first Checkout", async () => {
      await expect(checkoutUrl(ENV, d1Of(db), free, ORIGIN)).resolves.toBe(
        CHECKOUT
      );
      expect(routesOf(sent)).toStrictEqual([
        "POST /customers",
        "GET /subscriptions",
        "POST /checkouts",
      ]);

      const [customer, listed] = sent;

      expect(customer?.body).toStrictEqual({
        email: "ada@example.com",
        metadata: { account_id: free.id },
        name: "ada@example.com",
      });
      expect(customer?.headers.get("Idempotency-Key")).toBe(
        `customer-${free.id}`
      );
      expect(Object.fromEntries(listed?.query ?? [])).toStrictEqual({
        customer_id: "cus_new",
        page_size: "100",
      });
    });

    it("keeps the customer it made on the account", async () => {
      await checkoutUrl(ENV, d1Of(db), free, ORIGIN);

      await expect(accountById(d1Of(db), free.id)).resolves.toMatchObject({
        customerId: "cus_new",
      });
    });

    it("opens Checkout for the product, the account's customer and its id", async () => {
      await checkoutUrl(ENV, d1Of(db), free, ORIGIN);

      expect(sent.at(-1)?.body).toStrictEqual({
        cancel_url: `${ORIGIN}/account`,
        customer: { customer_id: "cus_new" },
        metadata: { account_id: free.id },
        product_cart: [{ product_id: "pdt_premium", quantity: 1 }],
        return_url: `${ORIGIN}/account`,
      });
    });

    it("sends the API key as a bearer token", async () => {
      await checkoutUrl(ENV, d1Of(db), free, ORIGIN);

      for (const request of sent) {
        expect(request.headers.get("Authorization")).toBe("Bearer key_123");
      }
    });

    it("uses the customer the account has, without making another", async () => {
      await checkoutUrl(
        ENV,
        d1Of(db),
        { ...free, customerId: "cus_1" },
        ORIGIN
      );

      expect(routesOf(sent)).toStrictEqual([
        "GET /subscriptions",
        "POST /checkouts",
      ]);
    });

    it("sends a customer with a subscription not ended to the portal, before the webhook says so", async () => {
      answer = checkoutAnswers(
        listing(
          subscription("sub_old", "cancelled"),
          subscription("sub_1", "on_hold")
        )
      );

      await expect(
        checkoutUrl(ENV, d1Of(db), { ...free, customerId: "cus_1" }, ORIGIN)
      ).resolves.toBe(PORTAL);
      expect(routesOf(sent)).not.toContain("POST /checkouts");
    });

    it("opens Checkout past a pending subscription, which was never paid", async () => {
      answer = checkoutAnswers(listing(subscription("sub_1", "pending")));

      await expect(
        checkoutUrl(ENV, d1Of(db), { ...free, customerId: "cus_1" }, ORIGIN)
      ).resolves.toBe(CHECKOUT);
    });

    it("opens Checkout when every subscription of the customer has ended", async () => {
      answer = checkoutAnswers(
        listing(
          subscription("sub_a", "cancelled"),
          subscription("sub_b", "failed"),
          subscription("sub_c", "expired")
        )
      );

      await expect(
        checkoutUrl(ENV, d1Of(db), { ...free, customerId: "cus_1" }, ORIGIN)
      ).resolves.toBe(CHECKOUT);
    });

    it("throws BillingUnavailableError when Dodo fails", async () => {
      answer = failing(500);

      await expect(
        checkoutUrl(ENV, d1Of(db), free, ORIGIN)
      ).rejects.toBeInstanceOf(BillingUnavailableError);
    });

    it("throws BillingUnavailableError while billing is not set up", async () => {
      await expect(
        checkoutUrl(
          { ...ENV, DODO_PAYMENTS_PRODUCT: "" },
          d1Of(db),
          free,
          ORIGIN
        )
      ).rejects.toBeInstanceOf(BillingUnavailableError);
      expect(sent).toStrictEqual([]);
    });
  });

  describe(portalUrl, () => {
    it("opens the customer portal and comes back to the account page", async () => {
      answer = () => reply({ link: "https://customer.dodopayments.com/s/1" });

      await expect(
        portalUrl(ENV, account({ customerId: "cus_1" }), ORIGIN)
      ).resolves.toBe("https://customer.dodopayments.com/s/1");
      expect(routesOf(sent)).toStrictEqual([
        "POST /customers/cus_1/customer-portal/session",
      ]);
      expect(sent[0]?.query.get("return_url")).toBe(`${ORIGIN}/account`);
    });
  });

  describe(applyDodoEvent, () => {
    let db: DatabaseSync;
    let ada: Account;

    /** Dodo holds sub_1 for ada with `status`, and no other subscription. */
    const holding = (
      status: string,
      fields: Record<string, DodoJson> = {}
    ): Answer =>
      dodoHolds(subscription("sub_1", status, { account_id: ada.id }, fields));

    beforeEach(async () => {
      db = migrated();
      ada = await accountForSignIn(d1Of(db), "ada@example.com", Date.now());
      answer = holding("active");
    });

    it("writes the subscription as Dodo holds it, not as the webhook had it", async () => {
      answer = holding("on_hold");

      await expect(
        applyDodoEvent(
          ENV,
          d1Of(db),
          event("subscription.active", "2026-12-01T00:00:10Z", "active")
        )
      ).resolves.toBe("applied");
      expect(routesOf(sent)).toStrictEqual([
        "GET /subscriptions/sub_1",
        "GET /subscriptions",
      ]);
      await expect(accountById(d1Of(db), ada.id)).resolves.toMatchObject({
        billingEventAt: Date.parse("2026-12-01T00:00:10Z") / 1000,
        currentPeriodEnd: PERIOD_END_SECONDS,
        customerId: "cus_1",
        subscriptionId: "sub_1",
        subscriptionStatus: "on_hold",
      });
    });

    it("ignores a webhook older than the one applied", async () => {
      await applyDodoEvent(
        ENV,
        d1Of(db),
        event("subscription.renewed", "2026-12-02T00:00:00Z")
      );

      answer = holding("on_hold");

      await expect(
        applyDodoEvent(
          ENV,
          d1Of(db),
          event("subscription.on_hold", "2026-12-01T00:00:00Z")
        )
      ).resolves.toBe("ignored");
      await expect(accountById(d1Of(db), ada.id)).resolves.toMatchObject({
        subscriptionStatus: "active",
      });
    });

    it("marks a cancelled subscription cancelled", async () => {
      answer = holding("cancelled");

      await applyDodoEvent(
        ENV,
        d1Of(db),
        event("subscription.cancelled", "2026-12-05T00:00:00Z")
      );

      await expect(accountById(d1Of(db), ada.id)).resolves.toMatchObject({
        subscriptionStatus: "cancelled",
      });
    });

    it("ignores a webhook for an account that does not exist", async () => {
      answer = dodoHolds(
        subscription("sub_1", "active", { account_id: "acc_gone" })
      );

      await expect(
        applyDodoEvent(
          ENV,
          d1Of(db),
          event("subscription.active", PERIOD_START)
        )
      ).resolves.toBe("ignored");
    });

    it("finds the account by its customer when the metadata lacks it", async () => {
      db.prepare("UPDATE accounts SET customer_id = 'cus_1' WHERE id = ?").run(
        ada.id
      );
      answer = dodoHolds(subscription("sub_1", "active"));

      await expect(
        applyDodoEvent(
          ENV,
          d1Of(db),
          event("subscription.active", PERIOD_START)
        )
      ).resolves.toBe("applied");
    });

    it("keeps the customer's paid subscription when another one is cancelled", async () => {
      answer = dodoHolds(
        subscription("sub_1", "cancelled", { account_id: ada.id }),
        subscription(
          "sub_2",
          "active",
          {},
          { next_billing_date: "2027-01-20T00:00:00Z" }
        ),
        subscription("sub_3", "active", {}, { product_id: "pdt_other" })
      );

      await applyDodoEvent(
        ENV,
        d1Of(db),
        event("subscription.cancelled", "2026-12-05T00:00:00Z")
      );

      await expect(accountById(d1Of(db), ada.id)).resolves.toMatchObject({
        currentPeriodEnd: Date.parse("2027-01-20T00:00:00Z") / 1000,
        subscriptionId: "sub_2",
        subscriptionStatus: "active",
      });
    });

    it("keeps a subscription in its grace period paid until the period the webhook names", async () => {
      answer = holding("past_due");

      await applyDodoEvent(ENV, d1Of(db), {
        business_id: "bus_1",
        timestamp: "2026-12-05T00:00:00Z",
        type: "subscription.past_due",
        data: {
          ...subscription("sub_1", "past_due"),
          past_due_ends_at: "2026-12-12T00:00:00Z",
        },
      });

      await expect(accountById(d1Of(db), ada.id)).resolves.toMatchObject({
        currentPeriodEnd: Date.parse("2026-12-12T00:00:00Z") / 1000,
        subscriptionStatus: "past_due",
      });
    });

    it("ignores a subscription to another product", async () => {
      answer = holding("active", { product_id: "pdt_other" });

      await expect(
        applyDodoEvent(
          ENV,
          d1Of(db),
          event("subscription.active", PERIOD_START)
        )
      ).resolves.toBe("ignored");
      await expect(accountById(d1Of(db), ada.id)).resolves.toMatchObject({
        subscriptionStatus: null,
      });
    });

    it("throws BillingUnavailableError when Dodo cannot be read, so Dodo retries", async () => {
      answer = failing(500);

      await expect(
        applyDodoEvent(
          ENV,
          d1Of(db),
          event("subscription.active", PERIOD_START)
        )
      ).rejects.toBeInstanceOf(BillingUnavailableError);
    });

    it("ignores a webhook type it does not handle, and a malformed one", async () => {
      await expect(
        applyDodoEvent(ENV, d1Of(db), {
          data: { payment_id: "pay_1" },
          timestamp: PERIOD_START,
          type: "payment.succeeded",
        })
      ).resolves.toBe("ignored");
      await expect(applyDodoEvent(ENV, d1Of(db), { type: 42 })).resolves.toBe(
        "ignored"
      );
      await expect(
        applyDodoEvent(ENV, d1Of(db), event("subscription.active", "yesterday"))
      ).resolves.toBe("ignored");
      expect(sent).toStrictEqual([]);
    });
  });

  describe(cancelAndRefund, () => {
    const customer = account({ customerId: "cus_1" });

    beforeEach(() => {
      answer = dodoAnswers();
    });

    it("cancels with the period's payment stamped, then refunds", async () => {
      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(routesOf(sent)).toStrictEqual([
        "GET /subscriptions",
        "GET /payments",
        "PATCH /subscriptions/sub_1",
        "GET /payments/pay_1/line-items",
        "POST /refunds",
      ]);

      const [, payments, cancel] = sent;

      expect(Object.fromEntries(payments?.query ?? [])).toStrictEqual({
        page_size: "100",
        status: "succeeded",
        subscription_id: "sub_1",
      });
      // Dodo merges the metadata, and takes `cancelled` with other fields.
      expect(cancel?.body).toStrictEqual({
        metadata: { refund_payment: "pay_1" },
        status: "cancelled",
      });
    });

    it("refunds the unused half of the payment, in the currency paid, once", async () => {
      await cancelAndRefund(ENV, customer, HALFWAY);

      const refund = sentTo(sent, "POST /refunds");

      expect(refund?.body).toStrictEqual({
        currency: "EUR",
        items: [{ amount: 1000, item_id: "pdt_premium", tax_inclusive: true }],
        metadata: { subscription: "sub_1" },
        payment_id: "pay_1",
        reason: "The account was deleted; the unused part of the period.",
      });
      expect(refund?.headers.get("Idempotency-Key")).toBe("refund-sub_1");
      expect(
        sentTo(sent, "GET /payments/pay_1/line-items")?.query.get("currency")
      ).toBe("EUR");
    });

    it("cancels every subscription of the customer that has not ended, not only the account's", async () => {
      answer = dodoAnswers({
        "GET /subscriptions": listing(
          subscription("sub_1", "active"),
          subscription("sub_2", "on_hold"),
          subscription("sub_old", "expired")
        ),
        "PATCH /subscriptions/sub_2": () =>
          reply(subscription("sub_2", "cancelled")),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      const cancels = sent.filter(
        (request) =>
          request.method === "PATCH" &&
          JSON.stringify(request.body).includes('"status":"cancelled"')
      );

      expect(cancels.map((request) => request.path)).toStrictEqual([
        "/subscriptions/sub_1",
        "/subscriptions/sub_2",
      ]);
    });

    it("cancels a subscription on hold without reading payments, and refunds nothing", async () => {
      answer = dodoAnswers({
        "GET /subscriptions": listing(subscription("sub_1", "on_hold")),
        "PATCH /subscriptions/sub_1": () =>
          reply(subscription("sub_1", "cancelled")),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(routesOf(sent)).toStrictEqual([
        "GET /subscriptions",
        "PATCH /subscriptions/sub_1",
      ]);
    });

    it("refunds nothing for a trial, which nobody paid for this period", async () => {
      answer = dodoAnswers({
        "GET /payments": () => reply({ items: [] }),
        "PATCH /subscriptions/sub_1": () =>
          reply(subscription("sub_1", "cancelled")),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(routesOf(sent)).not.toContain("POST /refunds");
      expect(routesOf(sent)).toContain("PATCH /subscriptions/sub_1");
    });

    it("cancels nothing Dodo has ended", async () => {
      answer = dodoAnswers({
        "GET /subscriptions": listing(
          subscription("sub_a", "cancelled"),
          subscription("sub_b", "failed"),
          subscription("sub_c", "expired")
        ),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(routesOf(sent)).toStrictEqual(["GET /subscriptions"]);
    });

    it("counts a customer Dodo no longer has as nothing to cancel", async () => {
      answer = dodoAnswers({ "GET /subscriptions": missing });

      await expect(
        cancelAndRefund(ENV, customer, HALFWAY)
      ).resolves.toBeUndefined();
    });

    it("refunds no more than the payment still holds after an earlier refund", async () => {
      answer = dodoAnswers({
        "GET /payments/pay_1/line-items": () =>
          reply({
            currency: "EUR",
            items: [
              {
                amount: 1653,
                items_id: "pdt_premium",
                refundable_amount: 400,
                tax: 347,
              },
            ],
            partial_refund_allowed: true,
          }),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(sentTo(sent, "POST /refunds")?.body).toMatchObject({
        items: [{ amount: 400 }],
      });
    });

    it("refunds nothing when the payment was refunded in full elsewhere", async () => {
      answer = dodoAnswers({
        "GET /payments/pay_1/line-items": () =>
          reply({
            currency: "EUR",
            items: [
              {
                amount: 1653,
                items_id: "pdt_premium",
                refundable_amount: 0,
                tax: 347,
              },
            ],
            partial_refund_allowed: true,
          }),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(routesOf(sent)).not.toContain("POST /refunds");
    });

    it("still asks for the refund when the line items say no partial refund, which can be stale", async () => {
      answer = dodoAnswers({
        "GET /payments/pay_1/line-items": () =>
          reply({
            currency: "EUR",
            items: [
              {
                amount: 1653,
                items_id: "pdt_premium",
                refundable_amount: 2000,
                tax: 347,
              },
            ],
            partial_refund_allowed: false,
          }),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(routesOf(sent)).toContain("POST /refunds");
    });

    it("on a retry before the refund, refunds the share left when Dodo canceled it, without cancelling again", async () => {
      answer = dodoAnswers({
        "GET /subscriptions": listing(
          subscription(
            "sub_1",
            "cancelled",
            { refund_payment: "pay_1" },
            { cancelled_at: new Date(HALFWAY).toISOString() }
          )
        ),
      });

      // A day later, the share is still the one at the cancellation.
      await cancelAndRefund(ENV, customer, HALFWAY + 86_400_000);

      expect(routesOf(sent)).toStrictEqual([
        "GET /subscriptions",
        "GET /refunds",
        "GET /payments/pay_1",
        "GET /payments/pay_1/line-items",
        "POST /refunds",
      ]);
      expect(sentTo(sent, "POST /refunds")?.body).toMatchObject({
        items: [{ amount: 1000 }],
      });
    });

    it("on a retry after the refund went through, does nothing more", async () => {
      answer = dodoAnswers({
        "GET /subscriptions": listing(
          subscription("sub_1", "cancelled", { refund_payment: "pay_1" })
        ),
        // The list leaves out metadata, so the refund is read for it.
        "GET /refunds": () =>
          reply({
            items: [
              { payment_id: "pay_1", refund_id: "ref_1", status: "pending" },
            ],
          }),
        "GET /refunds/ref_1": () =>
          reply({ metadata: { subscription: "sub_1" } }),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(routesOf(sent)).toStrictEqual([
        "GET /subscriptions",
        "GET /refunds",
        "GET /refunds/ref_1",
      ]);
    });

    it("on a retry, refunds past a dashboard refund of the payment and a failed refund of its own", async () => {
      answer = dodoAnswers({
        "GET /subscriptions": listing(
          subscription(
            "sub_1",
            "cancelled",
            { refund_payment: "pay_1" },
            {
              cancelled_at: new Date(HALFWAY).toISOString(),
            }
          )
        ),
        "GET /refunds": () =>
          reply({
            items: [
              { payment_id: "pay_1", refund_id: "ref_9", status: "succeeded" },
              { payment_id: "pay_1", refund_id: "ref_8", status: "failed" },
              { payment_id: "pay_0", refund_id: "ref_7", status: "succeeded" },
            ],
          }),
        "GET /refunds/ref_9": () => reply({ metadata: {} }),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      const routes = routesOf(sent);

      expect(routes).toContain("GET /refunds/ref_9");
      expect(routes).not.toContain("GET /refunds/ref_8");
      expect(routes).not.toContain("GET /refunds/ref_7");
      expect(routes).toContain("POST /refunds");
    });

    it("refunds nothing for a subscription canceled elsewhere", async () => {
      answer = dodoAnswers({
        "GET /subscriptions": listing(subscription("sub_1", "cancelled")),
      });

      await cancelAndRefund(ENV, customer, HALFWAY);

      expect(routesOf(sent)).toStrictEqual(["GET /subscriptions"]);
    });

    it("sends nothing for an account without a customer or a subscription", async () => {
      await cancelAndRefund(ENV, account(), HALFWAY);

      expect(sent).toStrictEqual([]);
    });

    it("throws BillingUnavailableError when the first request fails", async () => {
      answer = failing(500);

      await expect(
        cancelAndRefund(ENV, customer, HALFWAY)
      ).rejects.toBeInstanceOf(BillingUnavailableError);
    });

    it("throws BillingUnavailableError when the refund fails", async () => {
      answer = dodoAnswers({ "POST /refunds": failing(500) });

      await expect(
        cancelAndRefund(ENV, customer, HALFWAY)
      ).rejects.toBeInstanceOf(BillingUnavailableError);
    });
  });
});
