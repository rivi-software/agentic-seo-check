/**
 * The premium accounts in the EU D1 database `ACCOUNTS` (migrations-accounts/): one row per
 * address, with Dodo Payments' customer and subscription as the last webhook left them.
 * An account keeps no audits and no sites.
 */
import type { D1Like } from "../d1.js";
import { randomSecret } from "../secrets.js";
import { normalEmail } from "../site/waitlist.js";

/**
 * The statuses of a subscription Dodo Payments has ended for good: nothing to cancel, and a new one
 * may start beside it (https://docs.dodopayments.com/developer-resources/subscription-integration-guide).
 */
const ENDED_STATUSES = new Set(["cancelled", "failed", "expired"]);

export const subscriptionEnded = (status: string): boolean =>
  ENDED_STATUSES.has(status);

/**
 * Paid for now. Dodo keeps a trial, and a subscription canceled at the period's end, `active`
 * until the period ends; one whose renewal failed keeps access as `past_due` through the grace
 * period, when the business has one (https://docs.dodopayments.com/features/subscription), and
 * the account's period then ends with it.
 */
export const subscriptionPaid = (status: string | null): boolean =>
  status === "active" || status === "past_due";

/**
 * Keeps the customer out of a new Checkout, which would start a second subscription beside it.
 * A `pending` one was never paid (a Checkout left before the card went through), so it does not;
 * a live one that is not paid (on_hold, past_due, paused) is fixed in the portal.
 */
export const blocksCheckout = (status: string | null): boolean =>
  status !== null && !subscriptionEnded(status) && status !== "pending";

export interface Account {
  id: string;
  email: string;
  /** Dodo's customer (`cus_...`). */
  customerId: string | null;
  subscriptionId: string | null;
  subscriptionStatus: string | null;
  /** Unix seconds: the subscription's next billing date. */
  currentPeriodEnd: number | null;
  /** Unix seconds, of the webhook last applied. */
  billingEventAt: number | null;
}

interface Row {
  id: string;
  email: string;
  customer_id: string | null;
  subscription_id: string | null;
  subscription_status: string | null;
  current_period_end: number | null;
  billing_event_at: number | null;
}

const accountOf = (row: Row): Account => ({
  billingEventAt: row.billing_event_at,
  currentPeriodEnd: row.current_period_end,
  customerId: row.customer_id,
  email: row.email,
  id: row.id,
  subscriptionId: row.subscription_id,
  subscriptionStatus: row.subscription_status,
});

/** The account of an address, made on its first sign-in. `now` is in milliseconds. */
export const accountForSignIn = async (
  db: D1Like,
  email: string,
  now: number
): Promise<Account> => {
  const normal = normalEmail(email);

  if (normal === null) {
    // Callers pass addresses they have checked, so this is a bug, not a user's mistake.
    throw new Error("accountForSignIn needs a checked email address");
  }

  const row = await db
    .prepare(
      `INSERT INTO accounts (id, email, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET updated_at = excluded.updated_at
       RETURNING *`
    )
    .bind(`acc_${randomSecret(16)}`, normal, now, now)
    .first<Row>();

  if (row === null) {
    throw new Error("The accounts database returned no row for a sign-in");
  }

  return accountOf(row);
};

export const accountById = async (
  db: D1Like,
  id: string
): Promise<Account | null> => {
  const row = await db
    .prepare("SELECT * FROM accounts WHERE id = ?")
    .bind(id)
    .first<Row>();

  return row === null ? null : accountOf(row);
};

export const accountByCustomer = async (
  db: D1Like,
  customerId: string
): Promise<Account | null> => {
  const row = await db
    .prepare("SELECT * FROM accounts WHERE customer_id = ?")
    .bind(customerId)
    .first<Row>();

  return row === null ? null : accountOf(row);
};

export const linkCustomer = async (
  db: D1Like,
  id: string,
  customerId: string
): Promise<void> => {
  await db
    .prepare("UPDATE accounts SET customer_id = ?, updated_at = ? WHERE id = ?")
    .bind(customerId, Date.now(), id)
    .run();
};

/**
 * Writes a subscription from a Dodo webhook, unless a newer one already did (Dodo does not
 * deliver in order). Returns whether it wrote. Times are in seconds, so two webhooks can share
 * one: a webhook of the same second still writes, since the caller writes the subscription as
 * Dodo holds it now, not as the webhook's payload had it.
 */
export const applySubscription = async (
  db: D1Like,
  update: {
    accountId: string;
    customerId: string;
    subscriptionId: string;
    status: string;
    currentPeriodEnd: number;
    eventAt: number;
  }
): Promise<boolean> => {
  const row = await db
    .prepare(
      `UPDATE accounts
       SET customer_id = ?, subscription_id = ?, subscription_status = ?,
           current_period_end = ?, billing_event_at = ?, updated_at = ?
       WHERE id = ? AND (billing_event_at IS NULL OR billing_event_at <= ?)
       RETURNING id`
    )
    .bind(
      update.customerId,
      update.subscriptionId,
      update.status,
      update.currentPeriodEnd,
      update.eventAt,
      Date.now(),
      update.accountId,
      update.eventAt
    )
    .first<{ id: string }>();

  return row !== null;
};

/** Deletes the account and a sign-in code still pending for its address, so nothing of it is kept. */
export const deleteAccount = async (db: D1Like, id: string): Promise<void> => {
  const deleted = await db
    .prepare("DELETE FROM accounts WHERE id = ? RETURNING email")
    .bind(id)
    .first<{ email: string }>();

  if (deleted !== null) {
    await db
      .prepare("DELETE FROM sign_in_codes WHERE email = ?")
      .bind(deleted.email)
      .run();
  }
};
