-- Payments move from Stripe to Dodo Payments. The columns that named Stripe take names that name
-- no provider, and every billing value Stripe left is cleared: Stripe's ids mean nothing to Dodo,
-- and the premium host only ever ran on Stripe's test keys, so no account paid real money. An
-- account keeps its address and signs in as before; its first Subscribe makes a Dodo customer.
ALTER TABLE accounts RENAME COLUMN stripe_customer_id TO customer_id;
ALTER TABLE accounts RENAME COLUMN stripe_event_at TO billing_event_at;

UPDATE accounts
SET customer_id = NULL,
    subscription_id = NULL,
    subscription_status = NULL,
    current_period_end = NULL,
    billing_event_at = NULL;
