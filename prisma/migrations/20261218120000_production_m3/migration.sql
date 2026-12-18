-- T08 migration M3 (written 18 Dec 2026, docs/T08_PLAN.md sections 3 and 15).
-- NOT applied to the live database until the owner says so. Additive only: two
-- enums, one new ItemKind column, four new tables. No existing column changes
-- and no row is deleted. The generated part is `prisma migrate diff` output; the
-- lock timeout, the one-off type update and the CHECKs are added by hand.
--
-- Rollback while nothing uses it (kept as a note, never run by Prisma):
--   DROP TABLE "ProductionOrderLine", "ProductionOrder", "RecipeLine", "Recipe";
--   DROP TYPE "ProductionRole", "ProductionStatus";
--   ALTER TABLE "ItemKind" DROP COLUMN "canBeProduced";
-- Once orders exist the way back is forward only: orders are cancelled, never deleted.

-- Fail fast instead of queueing every request behind the ItemKind ALTER; rerun if it times out.
SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "ProductionStatus" AS ENUM ('DRAFT', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProductionRole" AS ENUM ('CONSUME', 'PRODUCE');

-- AlterTable
ALTER TABLE "ItemKind" ADD COLUMN     "canBeProduced" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Recipe" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "outputItemId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "outputQuantity" DECIMAL(14,3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecipeLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "componentItemId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "RecipeLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionOrder" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "status" "ProductionStatus" NOT NULL DEFAULT 'DRAFT',
    "number" TEXT,
    "recipeId" TEXT NOT NULL,
    "recipeVersion" INTEGER NOT NULL,
    "recipeOutputQuantity" DECIMAL(14,3) NOT NULL,
    "componentCost" DECIMAL(14,2),
    "outputItemId" TEXT NOT NULL,
    "outputItemName" TEXT NOT NULL,
    "outputUnitName" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "requestKey" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "source" "MovementSource" NOT NULL DEFAULT 'USER',
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionOrderLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "role" "ProductionRole" NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "unitName" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "recipeQuantity" DECIMAL(14,3),
    "unitCost" DECIMAL(14,4),
    "lineCost" DECIMAL(14,2),

    CONSTRAINT "ProductionOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Recipe_companyId_outputItemId_isActive_idx" ON "Recipe"("companyId", "outputItemId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Recipe_companyId_requestKey_key" ON "Recipe"("companyId", "requestKey");

-- CreateIndex
CREATE INDEX "RecipeLine_componentItemId_idx" ON "RecipeLine"("componentItemId");

-- CreateIndex
CREATE UNIQUE INDEX "RecipeLine_recipeId_lineNo_key" ON "RecipeLine"("recipeId", "lineNo");

-- CreateIndex
CREATE INDEX "ProductionOrder_companyId_status_createdAt_idx" ON "ProductionOrder"("companyId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionOrder_companyId_number_key" ON "ProductionOrder"("companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionOrder_companyId_requestKey_key" ON "ProductionOrder"("companyId", "requestKey");

-- CreateIndex
CREATE INDEX "ProductionOrderLine_itemId_idx" ON "ProductionOrderLine"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionOrderLine_orderId_lineNo_key" ON "ProductionOrderLine"("orderId", "lineNo");

-- AddForeignKey
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_outputItemId_fkey" FOREIGN KEY ("outputItemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_componentItemId_fkey" FOREIGN KEY ("componentItemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionOrder" ADD CONSTRAINT "ProductionOrder_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionOrder" ADD CONSTRAINT "ProductionOrder_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionOrder" ADD CONSTRAINT "ProductionOrder_outputItemId_fkey" FOREIGN KEY ("outputItemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionOrderLine" ADD CONSTRAINT "ProductionOrderLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionOrderLine" ADD CONSTRAINT "ProductionOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "ProductionOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionOrderLine" ADD CONSTRAINT "ProductionOrderLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One-off: the starting types that make things can be produced. Other types stay
-- off until the owner ticks them. The notice names the count and the types.
DO $$
DECLARE n integer; names text;
BEGIN
  WITH changed AS (
    UPDATE "ItemKind" SET "canBeProduced" = true
    WHERE lower(name) IN ('finished good', 'sub-assembly') RETURNING name
  )
  SELECT count(*), string_agg(DISTINCT name, ', ') INTO n, names FROM changed;
  RAISE NOTICE 'canBeProduced switched on for % item types: %', n, coalesce(names, 'none');
END $$;

-- Added by hand (Prisma doesn't manage CHECKs).
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_outputQuantity_positive" CHECK ("outputQuantity" > 0);
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "ProductionOrder" ADD CONSTRAINT "ProductionOrder_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "ProductionOrderLine" ADD CONSTRAINT "ProductionOrderLine_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "ProductionOrder" ADD CONSTRAINT "ProductionOrder_completed_has_number"
  CHECK ("status" <> 'COMPLETED' OR ("number" IS NOT NULL AND "completedAt" IS NOT NULL AND "componentCost" IS NOT NULL));
