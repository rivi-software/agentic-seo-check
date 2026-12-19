-- Payments move from Stripe to Dodo Payments. The account takes new columns that name no
-- provider, and every billing value Stripe left is cleared: Stripe's ids mean nothing to Dodo,
-- and the premium host only ever ran on Stripe's test keys, so no account paid real money. An
-- account keeps its address and signs in as before; its first Subscribe makes a Dodo customer.
--
-- Only adds, so the website's previous code, which runs until its deploy follows this
-- migration, and a rollback to it still find the columns they name. stripe_customer_id and
-- stripe_event_at stay, empty and unread, until a later migration drops them.

-- Dodo's customer id (cus_...), set before the first Checkout; null until then. UNIQUE through
-- an index, since SQLite adds no column with a UNIQUE constraint.
ALTER TABLE accounts ADD COLUMN customer_id TEXT;
CREATE UNIQUE INDEX accounts_customer_id ON accounts (customer_id);

-- The `timestamp` of the webhook last applied, in seconds, so an older one arriving late cannot
-- undo a newer one.
ALTER TABLE accounts ADD COLUMN billing_event_at INTEGER;

UPDATE accounts
SET stripe_customer_id = NULL,
    stripe_event_at = NULL,
    subscription_id = NULL,
    subscription_status = NULL,
    current_period_end = NULL;
