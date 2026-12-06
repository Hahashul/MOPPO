-- T07 migration M2 (owner-approved 6 Dec 2026, docs/T07_PLAN.md section 13).
-- Additive only: new enums, new Company profile columns (empty for existing
-- companies), Purchase, PurchaseLine and NumberSequence. The generated part is
-- `prisma migrate diff` output; the CHECKs at the end are added by hand.

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('DRAFT', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SupplyType" AS ENUM ('INTRA', 'INTER');

-- CreateEnum
CREATE TYPE "GstRegistration" AS ENUM ('REGULAR', 'COMPOSITION', 'UNREGISTERED');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "addressLine" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "gstRegistration" "GstRegistration",
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "pincode" TEXT,
ADD COLUMN     "stateCode" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'DRAFT',
    "number" TEXT,
    "supplierId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "supplierGstin" TEXT,
    "supplierStateCode" TEXT,
    "companyGstin" TEXT,
    "companyStateCode" TEXT,
    "companyGstRegistration" "GstRegistration",
    "billNo" TEXT NOT NULL,
    "billDate" DATE NOT NULL,
    "dueDate" DATE,
    "supplyType" "SupplyType" NOT NULL DEFAULT 'INTRA',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "roundOff" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "receivedAt" TIMESTAMP(3),
    "receivedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "requestKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "source" "MovementSource" NOT NULL DEFAULT 'USER',
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "hsn" TEXT,
    "unitName" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "rate" DECIMAL(14,2) NOT NULL,
    "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "taxableAmount" DECIMAL(14,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL,
    "cgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumberSequence" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "next" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NumberSequence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Purchase_companyId_billDate_id_idx" ON "Purchase"("companyId", "billDate", "id");

-- CreateIndex
CREATE INDEX "Purchase_companyId_supplierId_billDate_idx" ON "Purchase"("companyId", "supplierId", "billDate");

-- CreateIndex
CREATE INDEX "Purchase_companyId_status_billDate_idx" ON "Purchase"("companyId", "status", "billDate");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_companyId_number_key" ON "Purchase"("companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_companyId_requestKey_key" ON "Purchase"("companyId", "requestKey");

-- CreateIndex
CREATE INDEX "PurchaseLine_companyId_itemId_idx" ON "PurchaseLine"("companyId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseLine_purchaseId_lineNo_key" ON "PurchaseLine"("purchaseId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "NumberSequence_companyId_docType_period_key" ON "NumberSequence"("companyId", "docType", "period");

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumberSequence" ADD CONSTRAINT "NumberSequence_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Added by hand (Prisma doesn't manage CHECKs).
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_number_when_received"
  CHECK ("status" <> 'RECEIVED' OR ("number" IS NOT NULL AND "companyGstRegistration" IS NOT NULL));
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_roundOff_range" CHECK ("roundOff" BETWEEN -1 AND 1);
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_rate_not_negative" CHECK ("rate" >= 0);
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_discount_range" CHECK ("discountPercent" BETWEEN 0 AND 100);
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_taxRate_range" CHECK ("taxRate" BETWEEN 0 AND 100);
ALTER TABLE "NumberSequence" ADD CONSTRAINT "NumberSequence_next_positive" CHECK ("next" >= 1);
