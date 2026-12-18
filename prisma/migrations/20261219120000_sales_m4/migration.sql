-- T09 migration M4 (written 19 Dec 2026, docs/T09_PLAN.md sections 3 and 4.6).
-- NOT applied to the live database until the owner says so. Additive only: two
-- enums and two new tables. No existing column changes and no row is deleted.
-- The generated part is `prisma migrate diff` output; the lock timeout and the
-- CHECKs are added by hand.
--
-- Rollback while nothing uses it (kept as a note, never run by Prisma):
--   DROP TABLE "SaleLine", "Sale";
--   DROP TYPE "SaleSupplyType", "SaleStatus";
-- Once invoices exist the way back is forward only: invoices are cancelled, never deleted.

SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('DRAFT', 'ISSUED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SaleSupplyType" AS ENUM ('INTRA', 'INTER', 'NONE');

-- CreateTable
CREATE TABLE "Sale" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "status" "SaleStatus" NOT NULL DEFAULT 'DRAFT',
    "number" TEXT,
    "contactId" TEXT NOT NULL,
    "buyerName" TEXT NOT NULL,
    "buyerGstin" TEXT,
    "buyerStateCode" TEXT,
    "companyGstin" TEXT,
    "companyStateCode" TEXT,
    "companyGstRegistration" "GstRegistration",
    "invoiceDate" DATE NOT NULL,
    "supplyType" "SaleSupplyType" NOT NULL DEFAULT 'INTRA',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "requestKey" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3),
    "issuedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "amendCount" INTEGER NOT NULL DEFAULT 0,
    "amendedAt" TIMESTAMP(3),
    "amendedById" TEXT,
    "amendReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "source" "MovementSource" NOT NULL DEFAULT 'USER',
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "hsn" TEXT,
    "unitName" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unitPrice" DECIMAL(14,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL,
    "taxableAmount" DECIMAL(14,2) NOT NULL,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "SaleLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Sale_companyId_status_invoiceDate_idx" ON "Sale"("companyId", "status", "invoiceDate");

-- CreateIndex
CREATE INDEX "Sale_companyId_contactId_idx" ON "Sale"("companyId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_companyId_number_key" ON "Sale"("companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_companyId_requestKey_key" ON "Sale"("companyId", "requestKey");

-- CreateIndex
CREATE INDEX "SaleLine_companyId_itemId_idx" ON "SaleLine"("companyId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleLine_saleId_lineNo_key" ON "SaleLine"("saleId", "lineNo");

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written CHECKs: the rules the service also enforces, kept in the database too.
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_unitPrice_nonneg" CHECK ("unitPrice" >= 0);
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_taxRate_range" CHECK ("taxRate" >= 0 AND "taxRate" <= 100);
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_issued_has_number" CHECK ("status" <> 'ISSUED' OR ("number" IS NOT NULL AND "issuedAt" IS NOT NULL));
