-- Batch 3 (FIX_PLAN, docs/FIX_ARCH_BATCH3.md): credit notes, debit notes and (from
-- batch 4) supplier returns, and an allocation whose money comes from a note.
-- No row is changed or deleted. The generated part is `prisma migrate diff` output;
-- the lock timeout and the CHECKs are added by hand.
--
-- Once a note exists the way back is forward only: no code rollback after first use.

SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "NoteKind" AS ENUM ('SALE_CREDIT', 'SALE_DEBIT', 'PURCHASE_RETURN');

-- CreateEnum
CREATE TYPE "NoteStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NoteCondition" AS ENUM ('GOOD', 'DAMAGED', 'NO_GOODS', 'SHORT');

-- AlterTable
ALTER TABLE "PaymentAllocation" ADD COLUMN     "noteId" TEXT,
ALTER COLUMN "paymentId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "Note" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" "NoteKind" NOT NULL,
    "status" "NoteStatus" NOT NULL DEFAULT 'ACTIVE',
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "contactId" TEXT NOT NULL,
    "saleId" TEXT,
    "purchaseId" TEXT,
    "partyName" TEXT NOT NULL,
    "partyGstin" TEXT,
    "partyStateCode" TEXT,
    "partyAddress" JSONB,
    "companyGstin" TEXT,
    "companyStateCode" TEXT,
    "companyGstRegistration" "GstRegistration",
    "supplyType" "SaleSupplyType" NOT NULL,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "roundOff" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "supplierNoteNo" TEXT,
    "supplierNoteDate" DATE,
    "gstMonth" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "source" "MovementSource" NOT NULL DEFAULT 'USER',
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NoteLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "originalLineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "hsn" TEXT,
    "unitName" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unitPrice" DECIMAL(14,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL,
    "condition" "NoteCondition" NOT NULL,
    "taxableAmount" DECIMAL(14,2) NOT NULL,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(14,2) NOT NULL,
    "unitCost" DECIMAL(14,4),

    CONSTRAINT "NoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Note_companyId_saleId_idx" ON "Note"("companyId", "saleId");

-- CreateIndex
CREATE INDEX "Note_companyId_purchaseId_idx" ON "Note"("companyId", "purchaseId");

-- CreateIndex
CREATE INDEX "Note_companyId_contactId_date_idx" ON "Note"("companyId", "contactId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Note_companyId_number_key" ON "Note"("companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Note_companyId_requestKey_key" ON "Note"("companyId", "requestKey");

-- CreateIndex
CREATE INDEX "NoteLine_companyId_itemId_idx" ON "NoteLine"("companyId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "NoteLine_noteId_lineNo_key" ON "NoteLine"("noteId", "lineNo");

-- CreateIndex
CREATE INDEX "PaymentAllocation_noteId_idx" ON "PaymentAllocation"("noteId");

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoteLine" ADD CONSTRAINT "NoteLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoteLine" ADD CONSTRAINT "NoteLine_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoteLine" ADD CONSTRAINT "NoteLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written CHECKs: the rules the service also enforces, kept in the database too.
ALTER TABLE "PaymentAllocation" DROP CONSTRAINT "PaymentAllocation_one_document";
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_one_source" CHECK (("paymentId" IS NULL) <> ("noteId" IS NULL));
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_one_target" CHECK (("saleId" IS NULL) <> ("purchaseId" IS NULL));
ALTER TABLE "Note" ADD CONSTRAINT "Note_document_fits_kind" CHECK (
  ("saleId" IS NULL) <> ("purchaseId" IS NULL) AND ("kind" = 'PURCHASE_RETURN') = ("purchaseId" IS NOT NULL));
ALTER TABLE "Note" ADD CONSTRAINT "Note_total_not_negative" CHECK ("total" >= 0);
ALTER TABLE "Note" ADD CONSTRAINT "Note_cancelled_has_time" CHECK ("status" <> 'CANCELLED' OR "cancelledAt" IS NOT NULL);
ALTER TABLE "NoteLine" ADD CONSTRAINT "NoteLine_not_negative" CHECK ("quantity" >= 0 AND "taxableAmount" >= 0);
