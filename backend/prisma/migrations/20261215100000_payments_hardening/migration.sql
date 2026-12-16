-- Payments hardening: optimistic locking, escrow contestation window and a
-- database-level guarantee that a wallet can never go negative.
ALTER TABLE "payments"
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "escrow_releasable_at" TIMESTAMP(3);

CREATE INDEX "payments_escrow_releasable_at_idx"
  ON "payments"("escrow_releasable_at");

-- NOT VALID: enforced for every new write without failing on legacy rows that
-- an operator may need to repair manually first.
ALTER TABLE "professional_profiles"
  ADD CONSTRAINT "professional_profiles_wallet_balance_non_negative"
  CHECK ("wallet_balance" >= 0) NOT VALID;
