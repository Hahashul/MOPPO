-- What an invoice keeps about where it went. Invoices already issued stay blank on purpose.
ALTER TABLE "Sale"
  ADD COLUMN "buyerAddress" JSONB,
  ADD COLUMN "buyerPhone" TEXT,
  ADD COLUMN "deliveryAddress" JSONB,
  ADD COLUMN "reverseCharge" BOOLEAN NOT NULL DEFAULT false;
