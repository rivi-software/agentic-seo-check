/**
 * Dodo Payments (issue #229): Dodo is the merchant of record, so a subscription starts only
 * through its Checkout, and Dodo collects the tax. Its REST API is called through `fetch` with JSON
 * bodies, which bundles for workerd without the `dodopayments` package; the webhook's signature is
 * checked with `standardwebhooks`, the library of the spec Dodo signs by. The webhook writes what
 * Dodo says about a subscription to the account's row; nothing else does.
 */
import { Webhook } from "standardwebhooks";
import { z } from "zod";

import { ExpectedError } from "../../../src/core/errors.js";
import type { D1Like } from "../d1.js";
import {
  accountByCustomer,
  accountById,
  applySubscription,
  blocksCheckout,
  linkCustomer,
  subscriptionEnded,
  subscriptionPaid,
} from "./store.js";
import type { Account } from "./store.js";

/** Dodo's API per mode; keys, products, customers and webhooks never cross between them. */
const API = {
  live_mode: "https://live.dodopayments.com",
  test_mode: "https://test.dodopayments.com",
} as const;

export interface DodoEnv {
  DODO_PAYMENTS_API_KEY?: string;
  /** The webhook endpoint's signing secret (`whsec_...`). */
  DODO_PAYMENTS_WEBHOOK_KEY?: string;
  /** The one product a subscription has (`pdt_...`), so the price changes without a deploy. */
  DODO_PAYMENTS_PRODUCT?: string;
  /** `live_mode` charges cards; anything else, or nothing, is `test_mode`. */
  DODO_PAYMENTS_ENVIRONMENT?: string;
}

/** Live mode only when it is named, so a missing variable never charges anyone. */
export const liveMode = (env: DodoEnv): boolean =>
  env.DODO_PAYMENTS_ENVIRONMENT === "live_mode";

/** Dodo failed or is not set up: the page asks the user to try again, and nothing is reported. */
export class BillingUnavailableError extends ExpectedError {
  override name = "BillingUnavailableError";

  constructor(options: ErrorOptions = {}) {
    super("Payments are unavailable right now. Try again in a few minutes.", {
      ...options,
      reason: "billing",
    });
  }
}

export const billingOpen = (env: DodoEnv): boolean =>
  Boolean(env.DODO_PAYMENTS_API_KEY) &&
  Boolean(env.DODO_PAYMENTS_WEBHOOK_KEY) &&
  Boolean(env.DODO_PAYMENTS_PRODUCT);

/**
 * The cause of a BillingUnavailableError for an object Dodo does not have (a 404), as after a
 * test mode's data is cleared. Any caller that does not look for it fails as for any other error.
 */
const MISSING_AT_DODO = Symbol("not_found");

/** A JSON body as Dodo takes it. */
type Json =
  | string
  | number
  | boolean
  | null
  | Json[]
  | { [key: string]: Json | undefined };

interface DodoRequest {
  method: "GET" | "POST" | "PATCH";
  path: string;
  query?: URLSearchParams;
  body?: Json;
  /** Makes a retry of a request that moves money do nothing new, for Dodo's 24 hours. */
  idempotencyKey?: string;
}

/** One call to Dodo's API, read through `schema`. Any failure is a BillingUnavailableError. */
const dodo = async <T>(
  env: DodoEnv,
  request: DodoRequest,
  schema: z.ZodType<T>
): Promise<T> => {
  const key = env.DODO_PAYMENTS_API_KEY;

  if (!key) {
    throw new BillingUnavailableError();
  }

  const base = API[liveMode(env) ? "live_mode" : "test_mode"];

  const query =
    request.query !== undefined && request.query.size > 0
      ? `?${request.query}`
      : "";

  const headers = new Headers({ Authorization: `Bearer ${key}` });

  if (request.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (request.idempotencyKey !== undefined) {
    headers.set("Idempotency-Key", request.idempotencyKey);
  }

  let response: Response;

  try {
    response = await fetch(`${base}${request.path}${query}`, {
      body:
        request.body === undefined ? undefined : JSON.stringify(request.body),
      headers,
      method: request.method,
    });
  } catch (error) {
    throw new BillingUnavailableError({ cause: error });
  }

  if (!response.ok) {
    // Dodo's error body can name the customer, so none of it is read or kept.
    await response.body?.cancel();

    throw new BillingUnavailableError(
      response.status === 404 ? { cause: MISSING_AT_DODO } : {}
    );
  }

  const parsed = schema.safeParse(await response.json().catch(() => null));

  if (!parsed.success) {
    throw new BillingUnavailableError();
  }

  return parsed.data;
};

/** What `request` answers, or null when Dodo has no such object. */
const dodoUnlessMissing = async <T>(
  env: DodoEnv,
  request: DodoRequest,
  schema: z.ZodType<T>
): Promise<T | null> => {
  try {
    return await dodo(env, request, schema);
  } catch (error) {
    if (
      error instanceof BillingUnavailableError &&
      error.cause === MISSING_AT_DODO
    ) {
      return null;
    }

    throw error;
  }
};

/** Dodo's metadata: string keys, and the values this reads are strings. */
const Metadata = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
  .nullish()
  .transform((metadata) => metadata ?? {});

type MetadataOf = z.infer<typeof Metadata>;

const Text = z.string();

const textOf = (metadata: MetadataOf, key: string): string | undefined => {
  const value = Text.safeParse(metadata[key]);

  return value.success ? value.data : undefined;
};

/** A subscription as Dodo holds it; the fields this reads. Times are ISO 8601. */
const Subscription = z.object({
  subscription_id: z.string(),
  status: z.string(),
  customer: z.object({ customer_id: z.string() }),
  metadata: Metadata,
  next_billing_date: z.string(),
  previous_billing_date: z.string(),
  cancelled_at: z.string().nullish(),
  product_id: z.string().optional(),
});

type HeldSubscription = z.infer<typeof Subscription>;

const List = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item) });

/** The most a page holds; no customer here has as many subscriptions or payments. */
const PAGE_SIZE = "100";

/**
 * Every subscription of a customer, ended ones too
 * (https://docs.dodopayments.com/api-reference/subscriptions/get-subscriptions-1); none for a
 * customer Dodo no longer has.
 */
const subscriptionsOf = async (
  env: DodoEnv,
  customerId: string
): Promise<HeldSubscription[]> => {
  const page = await dodoUnlessMissing(
    env,
    {
      method: "GET",
      path: "/subscriptions",
      query: new URLSearchParams({
        customer_id: customerId,
        page_size: PAGE_SIZE,
      }),
    },
    List(Subscription)
  );

  return page?.items ?? [];
};

const Customer = z.object({ customer_id: z.string() });

/**
 * The account's Dodo customer, made and linked before its first Checkout, so every subscription
 * it starts (two tabs, or Subscribe again before the webhook lands) sits under one customer that
 * the account page sees and a deletion cancels. The idempotency key makes two Checkouts started
 * at once share one customer.
 */
const customerOf = async (
  env: DodoEnv,
  db: D1Like,
  account: Account
): Promise<string> => {
  if (account.customerId !== null) {
    return account.customerId;
  }

  const customer = await dodo(
    env,
    {
      body: {
        email: account.email,
        // Dodo asks for a name; the address is all an account has, and Checkout can change it.
        name: account.email,
        metadata: { account_id: account.id },
      },
      idempotencyKey: `customer-${account.id}`,
      method: "POST",
      path: "/customers",
    },
    Customer
  );

  await linkCustomer(db, account.id, customer.customer_id);

  return customer.customer_id;
};

const CheckoutSession = z.object({ checkout_url: z.string() });

const PortalSession = z.object({ link: z.string() });

/**
 * Where Subscribe leads: Dodo's Checkout for the account's customer, or Dodo's customer portal
 * when the customer already has a subscription that has not ended, which the account's row may not
 * show yet (Checkout's return_url can come back before the webhook does).
 */
export const checkoutUrl = async (
  env: DodoEnv,
  db: D1Like,
  account: Account,
  origin: string
): Promise<string> => {
  if (!billingOpen(env)) {
    throw new BillingUnavailableError();
  }

  const customer = await customerOf(env, db, account);
  const subscriptions = await subscriptionsOf(env, customer);

  if (subscriptions.some((each) => blocksCheckout(each.status))) {
    return portalUrl(env, { ...account, customerId: customer }, origin);
  }

  const session = await dodo(
    env,
    {
      body: {
        product_cart: [
          { product_id: env.DODO_PAYMENTS_PRODUCT ?? "", quantity: 1 },
        ],
        customer: { customer_id: customer },
        metadata: { account_id: account.id },
        return_url: `${origin}/account`,
        cancel_url: `${origin}/account`,
      },
      method: "POST",
      path: "/checkouts",
    },
    CheckoutSession
  );

  return session.checkout_url;
};

/** Dodo's customer portal, where the customer cancels, changes the card and finds invoices. */
export const portalUrl = async (
  env: DodoEnv,
  account: Account,
  origin: string
): Promise<string> => {
  if (account.customerId === null) {
    // The account page offers the portal only to an account with a customer.
    throw new Error("portalUrl needs an account with a Dodo customer");
  }

  const session = await dodo(
    env,
    {
      method: "POST",
      path: `/customers/${encodeURIComponent(account.customerId)}/customer-portal/session`,
      query: new URLSearchParams({ return_url: `${origin}/account` }),
    },
    PortalSession
  );

  return session.link;
};

/**
 * Checks a webhook's `webhook-id`, `webhook-timestamp` and `webhook-signature` as the Standard
 * Webhooks spec says, which Dodo signs by
 * (https://docs.dodopayments.com/developer-resources/webhooks): an HMAC-SHA256 of
 * `${id}.${timestamp}.${rawBody}`, any of the signatures (there are two while a secret rolls), and
 * a timestamp within five minutes of now. `standardwebhooks` does it, in constant time.
 */
export const verifyDodoSignature = (
  rawBody: string,
  headers: Headers,
  secret: string
): boolean => {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signature = headers.get("webhook-signature");

  if (id === null || timestamp === null || signature === null || !secret) {
    return false;
  }

  try {
    new Webhook(secret).verify(rawBody, {
      "webhook-id": id,
      "webhook-signature": signature,
      "webhook-timestamp": timestamp,
    });

    return true;
  } catch {
    // A bad signature, an old timestamp, or a secret that is not base64.
    return false;
  }
};

/**
 * The fields of a webhook this reads; Dodo sends many more. `past_due_ends_at`, the end of a
 * grace period, is in the webhook only, never in the API's subscription
 * (https://docs.dodopayments.com/features/subscription).
 */
const DodoEvent = z.object({
  type: z.string(),
  timestamp: z.string(),
  data: z.object({
    subscription_id: z.string().optional(),
    past_due_ends_at: z.string().nullish(),
  }),
});

const seconds = (iso: string): number | null => {
  const ms = Date.parse(iso);

  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
};

/** The account a subscription is for: the id Checkout put in its metadata, or else the customer's. */
const accountOfSubscription = (
  db: D1Like,
  subscription: HeldSubscription
): Promise<Account | null> => {
  const accountId = textOf(subscription.metadata, "account_id");

  return accountId === undefined
    ? accountByCustomer(db, subscription.customer.customer_id)
    : accountById(db, accountId);
};

/** Higher for a subscription that says more about what the customer has now. */
const standing = (status: string): number => {
  if (subscriptionPaid(status)) {
    return 3;
  }

  if (blocksCheckout(status)) {
    return 2;
  }

  return subscriptionEnded(status) ? 0 : 1;
};

/**
 * The subscription an account shows, of all of its customer's to this product: a paid one before
 * one that is not, a live one before a `pending` or an ended one, and of two alike the one paid
 * further ahead. Two Checkouts can each start a subscription, so the one a webhook names is not
 * always the one that counts.
 */
const currentOf = (
  first: HeldSubscription,
  rest: HeldSubscription[]
): HeldSubscription => {
  let best = first;

  for (const each of rest) {
    const byStanding = standing(each.status) - standing(best.status);

    if (
      byStanding > 0 ||
      (byStanding === 0 &&
        Date.parse(each.next_billing_date) > Date.parse(best.next_billing_date))
    ) {
      best = each;
    }
  }

  return best;
};

/**
 * Applies a webhook to the account it names. Anything else (another type, an account deleted
 * since, an event older than the row's) is `ignored`, which the webhook still answers 2xx, so Dodo
 * does not retry it.
 *
 * A `subscription.*` event writes the customer's current subscription (`currentOf`) as Dodo holds
 * it now, read from the API, not the event's payload: Dodo does not deliver in order
 * (https://docs.dodopayments.com/developer-resources/webhooks), so whichever arrives last writes
 * the current state. A subscription in a grace period (`past_due`) is paid until the period the
 * webhook names ends. A failed read throws BillingUnavailableError, so the webhook answers non-2xx
 * and Dodo retries.
 */
export const applyDodoEvent = async (
  env: DodoEnv,
  db: D1Like,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the webhook's JSON, parsed here
  event: unknown
): Promise<"applied" | "ignored"> => {
  const parsed = DodoEvent.safeParse(event);

  if (!parsed.success) {
    return "ignored";
  }

  const { type, timestamp, data } = parsed.data;
  const eventAt = seconds(timestamp);

  if (
    !type.startsWith("subscription.") ||
    data.subscription_id === undefined ||
    eventAt === null
  ) {
    return "ignored";
  }

  const subscription = await dodo(
    env,
    {
      method: "GET",
      path: `/subscriptions/${encodeURIComponent(data.subscription_id)}`,
    },
    Subscription
  );

  // Another product of the same business is none of this site's business.
  if (
    subscription.product_id !== undefined &&
    env.DODO_PAYMENTS_PRODUCT &&
    subscription.product_id !== env.DODO_PAYMENTS_PRODUCT
  ) {
    return "ignored";
  }

  const account = await accountOfSubscription(db, subscription);

  if (account === null) {
    return "ignored";
  }

  const customerId = subscription.customer.customer_id;
  const held = await subscriptionsOf(env, customerId);

  const others = held.filter(
    (each) =>
      each.subscription_id !== subscription.subscription_id &&
      (each.product_id === undefined ||
        !env.DODO_PAYMENTS_PRODUCT ||
        each.product_id === env.DODO_PAYMENTS_PRODUCT)
  );

  const current = currentOf(subscription, others);

  const graceEnd =
    current === subscription &&
    current.status === "past_due" &&
    data.past_due_ends_at
      ? data.past_due_ends_at
      : null;

  const periodEnd = seconds(graceEnd ?? current.next_billing_date);

  if (periodEnd === null) {
    return "ignored";
  }

  const written = await applySubscription(db, {
    accountId: account.id,
    currentPeriodEnd: periodEnd,
    customerId,
    eventAt,
    status: current.status,
    subscriptionId: current.subscription_id,
  });

  return written ? "applied" : "ignored";
};

/** The metadata key that names the payment a canceled subscription's unused time comes off. */
const REFUND_PAYMENT = "refund_payment";

const Payment = z.object({
  payment_id: z.string(),
  total_amount: z.number().int(),
  currency: z.string(),
  created_at: z.string(),
});

const LineItems = z.object({
  items: z.array(
    z.object({
      items_id: z.string(),
      refundable_amount: z.number().int(),
    })
  ),
});

/** A refund as `GET /refunds` lists it, which leaves out its metadata. */
const ListedRefund = z.object({
  refund_id: z.string(),
  payment_id: z.string(),
  status: z.string(),
});

/** A refund as `GET /refunds/{id}` gives it, metadata included. */
const Refund = z.object({ metadata: Metadata });

const Created = z.object({ refund_id: z.string() });

/**
 * The payment of the subscription's current period: its latest that succeeded, made on or after
 * the period began. None for a trial, or for a period whose renewal failed.
 */
const paymentOfPeriod = async (
  env: DodoEnv,
  subscription: HeldSubscription
): Promise<z.infer<typeof Payment> | null> => {
  const periodStart = Date.parse(subscription.previous_billing_date);

  const payments = await dodo(
    env,
    {
      method: "GET",
      path: "/payments",
      query: new URLSearchParams({
        page_size: PAGE_SIZE,
        status: "succeeded",
        subscription_id: subscription.subscription_id,
      }),
    },
    List(Payment)
  );

  const ofPeriod = payments.items
    .filter((payment) => Date.parse(payment.created_at) >= periodStart)
    .toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  return ofPeriod[0] ?? null;
};

/**
 * Whether a refund this code made for the subscription is already at Dodo. `GET /refunds` lists a
 * subscription's refunds without their metadata
 * (https://docs.dodopayments.com/api-reference/refunds/get-refunds), so each one of the stamped
 * payment that has not failed is read for it. A refund made in the dashboard has no such metadata
 * and does not count: the payment's refundable amount caps this one instead.
 */
const refundedBefore = async (
  env: DodoEnv,
  subscriptionId: string,
  paymentId: string
): Promise<boolean> => {
  const listed = await dodo(
    env,
    {
      method: "GET",
      path: "/refunds",
      query: new URLSearchParams({
        page_size: PAGE_SIZE,
        subscription_id: subscriptionId,
      }),
    },
    List(ListedRefund)
  );

  const candidates = listed.items.filter(
    (refund) => refund.payment_id === paymentId && refund.status !== "failed"
  );

  for (const candidate of candidates) {
    // oxlint-disable-next-line no-await-in-loop -- a payment has one or two refunds at most
    const refund = await dodo(
      env,
      {
        method: "GET",
        path: `/refunds/${encodeURIComponent(candidate.refund_id)}`,
      },
      Refund
    );

    if (textOf(refund.metadata, "subscription") === subscriptionId) {
      return true;
    }
  }

  return false;
};

/**
 * The share of the period left at `endedAt` (milliseconds): what the customer paid for and will
 * not use, between 0 and 1.
 */
const unusedShare = (
  subscription: HeldSubscription,
  endedAt: number
): number => {
  const start = Date.parse(subscription.previous_billing_date);
  const end = Date.parse(subscription.next_billing_date);

  if (!(end > start)) {
    return 0;
  }

  return Math.min(1, Math.max(0, (end - endedAt) / (end - start)));
};

/**
 * Ends one subscription now and refunds its unused time, from what Dodo's docs say:
 * - `PATCH /subscriptions/{id}` with `status: "cancelled"` ends it at once, and may carry
 *   `metadata`, which Dodo merges in; only `paused` and `active` must be sent alone
 *   (https://docs.dodopayments.com/api-reference/subscriptions/patch-subscriptions).
 *   An immediate cancellation refunds nothing by itself
 *   (https://docs.dodopayments.com/features/customer-portal).
 * - `GET /payments?subscription_id=&status=succeeded` lists what it was paid, and
 *   `GET /payments/{id}/line-items` what of each payment is left to refund, per item
 *   (https://docs.dodopayments.com/api-reference/payments/retrieve-line-items).
 * - `POST /refunds` takes the payment, an `amount` per item in the `currency` the customer paid
 *   in, tax included by default, and `metadata`; `GET /refunds?subscription_id=` lists them
 *   (https://docs.dodopayments.com/api-reference/refunds/post-refunds).
 *
 * Only the current period is refunded, and only when it was paid: a subscription on hold, or on a
 * trial, is canceled with nothing to refund. The paid period's payment is written to the
 * subscription's metadata in the request that cancels it, so a retry finds it on the canceled
 * subscription;
 * one canceled elsewhere (in the portal, or by Dodo after failed payments) has none, and is refunded
 * nothing. The share refunded is the period left when Dodo canceled it (`cancelled_at`), so a retry
 * refunds the same amount.
 *
 * A retry is safe at any time: the refund carries the subscription's id in its metadata and is not
 * made again when one does, its idempotency key is the subscription's, and it is never more than
 * the payment still holds, so a refund made in Dodo's dashboard first does not make it fail.
 */
const cancelOne = async (
  env: DodoEnv,
  held: HeldSubscription,
  now: number
): Promise<void> => {
  let subscription = held;
  let payment: z.infer<typeof Payment> | null = null;

  if (subscriptionEnded(held.status)) {
    // A retry: the payment stamped by the try that canceled it, unless that try refunded already.
    const stamped = textOf(held.metadata, REFUND_PAYMENT);

    if (
      stamped === undefined ||
      (await refundedBefore(env, held.subscription_id, stamped))
    ) {
      return;
    }

    payment = await dodo(
      env,
      { method: "GET", path: `/payments/${encodeURIComponent(stamped)}` },
      Payment
    );
  } else {
    const paid = subscriptionPaid(held.status)
      ? await paymentOfPeriod(env, held)
      : null;

    payment = paid !== null && paid.total_amount > 0 ? paid : null;

    // Dodo merges `metadata` into what the subscription holds, so the stamp keeps the rest, and
    // answers with the subscription as canceled, `cancelled_at` included.
    subscription = await dodo(
      env,
      {
        body:
          payment === null
            ? { status: "cancelled" }
            : {
                metadata: { [REFUND_PAYMENT]: payment.payment_id },
                status: "cancelled",
              },
        method: "PATCH",
        path: `/subscriptions/${encodeURIComponent(held.subscription_id)}`,
      },
      Subscription
    );
  }

  if (payment === null) {
    return;
  }

  const refundPayment = payment.payment_id;

  const lines = await dodo(
    env,
    {
      method: "GET",
      path: `/payments/${encodeURIComponent(refundPayment)}/line-items`,
      query: new URLSearchParams({ currency: payment.currency }),
    },
    LineItems
  );

  // `partial_refund_allowed` is not read: it can say false for hours after Dodo allows a partial
  // refund, which `POST /refunds` checks itself
  // (https://docs.dodopayments.com/features/transactions/refunds). When Dodo refuses, the error
  // keeps the account, and a later try refunds.
  const [item] = lines.items;

  if (item === undefined) {
    return;
  }

  const endedAt = subscription.cancelled_at
    ? Date.parse(subscription.cancelled_at)
    : now;

  const amount = Math.min(
    Math.floor(payment.total_amount * unusedShare(subscription, endedAt)),
    item.refundable_amount
  );

  if (amount <= 0) {
    return;
  }

  await dodo(
    env,
    {
      body: {
        currency: payment.currency,
        items: [{ item_id: item.items_id, amount, tax_inclusive: true }],
        metadata: { subscription: subscription.subscription_id },
        payment_id: refundPayment,
        reason: "The account was deleted; the unused part of the period.",
      },
      idempotencyKey: `refund-${subscription.subscription_id}`,
      method: "POST",
      path: "/refunds",
    },
    Created
  );
};

/**
 * Ends every subscription of an account's customer that has not ended, now, and refunds the
 * unused time, before the account is deleted. Every one, not only the subscription the account's
 * row names: two Checkouts can each start one, and no paid subscription may outlive its account.
 * A canceled one stamped with a payment to refund is read again too, so a retry finishes a refund
 * an earlier try left undone. A customer Dodo no longer has has nothing to cancel.
 *
 * `now` is in milliseconds.
 */
export const cancelAndRefund = async (
  env: DodoEnv,
  account: Account,
  now: number = Date.now()
): Promise<void> => {
  // An account has a subscription only under its customer: the webhook writes both at once.
  const held =
    account.customerId === null
      ? []
      : await subscriptionsOf(env, account.customerId);

  const due = held.filter(
    (each) =>
      !subscriptionEnded(each.status) ||
      textOf(each.metadata, REFUND_PAYMENT) !== undefined
  );

  for (const subscription of due) {
    // oxlint-disable-next-line no-await-in-loop -- one at a time, so a failure stops before the next
    await cancelOne(env, subscription, now);
  }
};
