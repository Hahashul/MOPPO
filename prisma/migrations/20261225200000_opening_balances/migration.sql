-- Batch 5 (FIX_PLAN, docs/FIX_ARCH_BATCH3.md): old supplier bills whose goods are already
-- in the opening stock, and opening dues. No row is changed or deleted.
-- Once an opening due has a payment the way back is forward only.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "PurchaseLine" ADD COLUMN "stockAlreadyCounted" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "OpeningDueStatus" AS ENUM ('ACTIVE', 'CANCELLED');

CREATE TABLE "OpeningDue" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "direction" "PaymentDirection" NOT NULL,
    "billNo" TEXT NOT NULL,
    "billDate" DATE NOT NULL,
    "dueDate" DATE,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" "OpeningDueStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "requestKey" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "source" "MovementSource" NOT NULL DEFAULT 'USER',
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "OpeningDue_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OpeningDue_companyId_requestKey_key" ON "OpeningDue"("companyId", "requestKey");
CREATE INDEX "OpeningDue_companyId_contactId_idx" ON "OpeningDue"("companyId", "contactId");

ALTER TABLE "OpeningDue" ADD CONSTRAINT "OpeningDue_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpeningDue" ADD CONSTRAINT "OpeningDue_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentAllocation" ADD COLUMN "openingDueId" TEXT;
CREATE INDEX "PaymentAllocation_openingDueId_idx" ON "PaymentAllocation"("openingDueId");
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_openingDueId_fkey" FOREIGN KEY ("openingDueId") REFERENCES "OpeningDue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written CHECKs.
ALTER TABLE "PaymentAllocation" DROP CONSTRAINT "PaymentAllocation_one_target";
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_one_target" CHECK (num_nonnulls("saleId", "purchaseId", "openingDueId") = 1);
ALTER TABLE "OpeningDue" ADD CONSTRAINT "OpeningDue_amount_above_zero" CHECK ("amount" > 0);
ALTER TABLE "OpeningDue" ADD CONSTRAINT "OpeningDue_cancelled_has_time" CHECK ("status" <> 'CANCELLED' OR "cancelledAt" IS NOT NULL);
