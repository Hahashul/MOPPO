-- Batch 4 (FIX_PLAN): what actually came in on a bill line. Empty means all of it.
-- The supplier credit note columns on "Note" were added in batch 3.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "PurchaseLine" ADD COLUMN "receivedQuantity" DECIMAL(14,3);
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_received_within_billed"
  CHECK ("receivedQuantity" >= 0 AND "receivedQuantity" <= "quantity");
