/** The accounts store against the migration's own tables in SQLite. */
import { DatabaseSync } from "node:sqlite";

import { beforeEach, describe, expect, it } from "vitest";

import {
  accountByCustomer,
  accountById,
  accountForSignIn,
  applySubscription,
  deleteAccount,
  linkCustomer,
} from "../src/accounts/store.ts";
import {
  ACCOUNTS_MIGRATIONS,
  ACCOUNTS_SCHEMA,
} from "./helpers/accounts-schema.ts";
import { d1Of } from "./helpers/d1.ts";

const NOW = Date.UTC(2026, 10, 24, 12);

let db: DatabaseSync;

const subscription = (status: string, eventAt: number) => ({
  accountId: "",
  currentPeriodEnd: 1_800_000_000,
  customerId: "cus_x",
  eventAt,
  status,
  subscriptionId: "sub_x",
});

describe("accounts store", () => {
  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec(ACCOUNTS_SCHEMA);
  });

  it("makes one account per address, whatever the case of the domain", async () => {
    const first = await accountForSignIn(d1Of(db), " Ann@Example.COM", NOW);
    const again = await accountForSignIn(d1Of(db), "Ann@example.com", NOW + 1);

    expect(again.id).toBe(first.id);
    expect(first.id).toMatch(/^acc_[\w-]{22,}$/u);
    expect(first.email).toBe("Ann@example.com");
    expect(first.subscriptionStatus).toBeNull();
  });

  it("clears what Stripe left on an account when payments move to Dodo", () => {
    const old = new DatabaseSync(":memory:");

    const [first = "", second = ""] = ACCOUNTS_MIGRATIONS;

    old.exec(first);
    old
      .prepare(
        `INSERT INTO accounts (id, email, stripe_customer_id, subscription_id,
           subscription_status, current_period_end, stripe_event_at, created_at, updated_at)
         VALUES ('acc_1', 'ann@example.com', 'cus_stripe', 'sub_stripe', 'active', 1, 1, 1, 1)`
      )
      .run();
    old.exec(second);

    expect(old.prepare("SELECT * FROM accounts").get()).toMatchObject({
      billing_event_at: null,
      current_period_end: null,
      customer_id: null,
      email: "ann@example.com",
      id: "acc_1",
      stripe_customer_id: null,
      stripe_event_at: null,
      subscription_id: null,
      subscription_status: null,
    });
  });

  it("keeps the columns the website's previous code names, so it runs on until its deploy", () => {
    const old = new DatabaseSync(":memory:");

    old.exec(ACCOUNTS_SCHEMA);

    expect(() =>
      old
        .prepare(
          "UPDATE accounts SET stripe_customer_id = ?, stripe_event_at = ? WHERE id = ?"
        )
        .run("cus_stripe", 1, "acc_1")
    ).not.toThrow();
  });

  it("holds one account to a Dodo customer", () => {
    const fresh = new DatabaseSync(":memory:");

    fresh.exec(ACCOUNTS_SCHEMA);

    const insert = fresh.prepare(
      `INSERT INTO accounts (id, email, customer_id, created_at, updated_at)
       VALUES (?, ?, 'cus_1', 1, 1)`
    );

    insert.run("acc_1", "ann@example.com");

    expect(() => insert.run("acc_2", "bob@example.com")).toThrow(
      "UNIQUE constraint failed: accounts.customer_id"
    );
  });

  it("applies a newer subscription event and ignores an older one", async () => {
    const d1 = d1Of(db);
    const { id } = await accountForSignIn(d1, "ann@example.com", NOW);

    const wrote = await applySubscription(d1, {
      ...subscription("active", 200),
      accountId: id,
    });

    const stale = await applySubscription(d1, {
      ...subscription("cancelled", 100),
      accountId: id,
    });

    const account = await accountById(d1, id);

    expect(wrote).toBeTruthy();
    expect(stale).toBeFalsy();
    expect(account?.subscriptionStatus).toBe("active");
    expect(account?.billingEventAt).toBe(200);
    expect(account?.currentPeriodEnd).toBe(1_800_000_000);
  });

  it("applies a second event of the same second", async () => {
    const d1 = d1Of(db);
    const { id } = await accountForSignIn(d1, "ann@example.com", NOW);

    await applySubscription(d1, {
      ...subscription("pending", 200),
      accountId: id,
    });

    const wrote = await applySubscription(d1, {
      ...subscription("active", 200),
      accountId: id,
    });

    const account = await accountById(d1, id);

    expect(wrote).toBeTruthy();
    expect(account?.subscriptionStatus).toBe("active");
  });

  it("finds an account by its Dodo customer once linked", async () => {
    const d1 = d1Of(db);
    const { id } = await accountForSignIn(d1, "ann@example.com", NOW);
    const before = await accountByCustomer(d1, "cus_x");

    await linkCustomer(d1, id, "cus_x");

    const linked = await accountByCustomer(d1, "cus_x");

    expect(before).toBeNull();
    expect(linked?.id).toBe(id);
  });

  it("deletes an account", async () => {
    const d1 = d1Of(db);
    const { id } = await accountForSignIn(d1, "ann@example.com", NOW);

    await deleteAccount(d1, id);

    await expect(accountById(d1, id)).resolves.toBeNull();
  });

  it("deletes the account's pending sign-in code with it, and no other address's", async () => {
    const d1 = d1Of(db);
    const { id } = await accountForSignIn(d1, "Ann@Example.com", NOW);

    const insert = db.prepare(
      "INSERT INTO sign_in_codes (email, code_hash, attempts, expires_at, sent_at) VALUES (?, 'hash', 0, ?, ?)"
    );

    insert.run("Ann@example.com", NOW + 600_000, NOW);
    insert.run("bob@example.com", NOW + 600_000, NOW);

    await deleteAccount(d1, id);

    const left = db.prepare("SELECT email FROM sign_in_codes").all();

    expect(left.map((row) => row["email"])).toStrictEqual(["bob@example.com"]);
  });
});
