-- Batch 14: delivery challans and e-way bill numbers. New tables and new empty columns only.
SET lock_timeout = '10s';

CREATE TYPE "ChallanStatus" AS ENUM ('OPEN', 'RETURNED', 'CANCELLED');
CREATE TYPE "ChallanPurpose" AS ENUM ('JOB_WORK', 'SAMPLE', 'ON_APPROVAL', 'SUPPLIER_RETURN', 'INVOICE_LATER');

CREATE TABLE "Challan" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "status" "ChallanStatus" NOT NULL DEFAULT 'OPEN',
    "purpose" "ChallanPurpose" NOT NULL,
    "number" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "buyerName" TEXT NOT NULL,
    "buyerGstin" TEXT,
    "buyerStateCode" TEXT,
    "buyerAddress" JSONB,
    "challanDate" DATE NOT NULL,
    "supplyType" "SaleSupplyType" NOT NULL DEFAULT 'INTRA',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "vehicle" TEXT,
    "transporter" TEXT,
    "ewayBillNo" TEXT,
    "ewayBillDate" TEXT,
    "requestKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "source" "MovementSource" NOT NULL DEFAULT 'USER',
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Challan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChallanLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "challanId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "hsn" TEXT,
    "unitName" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "returnedQuantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "unitPrice" DECIMAL(14,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL,
    "taxableAmount" DECIMAL(14,2) NOT NULL,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(14,2) NOT NULL,
    CONSTRAINT "ChallanLine_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Sale" ADD COLUMN "challanId" TEXT, ADD COLUMN "ewayBillNo" TEXT, ADD COLUMN "ewayBillDate" TEXT;
ALTER TABLE "Note" ADD COLUMN "ewayBillNo" TEXT, ADD COLUMN "ewayBillDate" TEXT;

CREATE UNIQUE INDEX "Challan_companyId_number_key" ON "Challan"("companyId", "number");
CREATE UNIQUE INDEX "Challan_companyId_requestKey_key" ON "Challan"("companyId", "requestKey");
CREATE INDEX "Challan_companyId_status_challanDate_idx" ON "Challan"("companyId", "status", "challanDate");
CREATE UNIQUE INDEX "ChallanLine_challanId_lineNo_key" ON "ChallanLine"("challanId", "lineNo");
CREATE INDEX "ChallanLine_companyId_itemId_idx" ON "ChallanLine"("companyId", "itemId");
-- Added by hand (Prisma doesn't manage partial indexes): one draft or issued invoice per challan.
CREATE UNIQUE INDEX "Sale_one_live_per_challan" ON "Sale"("challanId") WHERE "status" IN ('DRAFT', 'ISSUED');

ALTER TABLE "Challan" ADD CONSTRAINT "Challan_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Challan" ADD CONSTRAINT "Challan_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChallanLine" ADD CONSTRAINT "ChallanLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChallanLine" ADD CONSTRAINT "ChallanLine_challanId_fkey" FOREIGN KEY ("challanId") REFERENCES "Challan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChallanLine" ADD CONSTRAINT "ChallanLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_challanId_fkey" FOREIGN KEY ("challanId") REFERENCES "Challan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
