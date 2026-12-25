-- Production in parts: one row per run. Each order completed before this becomes one run.
SET lock_timeout = '10s';

CREATE TYPE "ProductionRunStatus" AS ENUM ('ACTIVE', 'CANCELLED');

ALTER TABLE "ProductionOrder" ADD COLUMN "closeReason" TEXT, ADD COLUMN "closedAt" TIMESTAMP(3), ADD COLUMN "closedById" TEXT;

CREATE TABLE "ProductionRun" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "runNo" INTEGER NOT NULL,
    "status" "ProductionRunStatus" NOT NULL DEFAULT 'ACTIVE',
    "goodQuantity" DECIMAL(14,3) NOT NULL,
    "rejectedQuantity" DECIMAL(14,3) NOT NULL,
    "materialCost" DECIMAL(14,2) NOT NULL,
    "date" DATE NOT NULL,
    "note" TEXT,
    "requestKey" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "source" "MovementSource" NOT NULL DEFAULT 'USER',
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    CONSTRAINT "ProductionRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductionRun_orderId_runNo_key" ON "ProductionRun"("orderId", "runNo");
CREATE UNIQUE INDEX "ProductionRun_companyId_requestKey_key" ON "ProductionRun"("companyId", "requestKey");
CREATE INDEX "ProductionRun_companyId_status_date_idx" ON "ProductionRun"("companyId", "status", "date");

ALTER TABLE "ProductionRun" ADD CONSTRAINT "ProductionRun_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionRun" ADD CONSTRAINT "ProductionRun_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "ProductionOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Added by hand (Prisma doesn't manage CHECKs).
ALTER TABLE "ProductionRun" ADD CONSTRAINT "ProductionRun_quantities"
  CHECK ("goodQuantity" >= 0 AND "rejectedQuantity" >= 0 AND "goodQuantity" + "rejectedQuantity" > 0);
ALTER TABLE "ProductionOrder" DROP CONSTRAINT "ProductionOrder_completed_has_number";
ALTER TABLE "ProductionOrder" ADD CONSTRAINT "ProductionOrder_completed_has_number"
  CHECK (("status" NOT IN ('PART_DONE', 'COMPLETED') OR ("number" IS NOT NULL AND "componentCost" IS NOT NULL))
    AND ("status" <> 'COMPLETED' OR "completedAt" IS NOT NULL));

-- Every order that has a number was made in one go: run 1, all good, cost and India-time date from the order.
INSERT INTO "ProductionRun" ("id", "companyId", "orderId", "runNo", "status", "goodQuantity", "rejectedQuantity", "materialCost", "date",
  "requestKey", "createdById", "source", "agentId", "createdAt", "cancelledAt", "cancelledById", "cancelReason")
SELECT gen_random_uuid()::text, o."companyId", o."id", 1,
  (CASE WHEN o."status" = 'CANCELLED' THEN 'CANCELLED' ELSE 'ACTIVE' END)::"ProductionRunStatus",
  o."quantity", 0, COALESCE(o."componentCost", 0),
  ((COALESCE(o."completedAt", o."createdAt") AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date,
  'PRODUCTION_RUN:before-runs:' || o."id", COALESCE(o."completedById", o."createdById"), o."source", o."agentId",
  COALESCE(o."completedAt", o."createdAt"), o."cancelledAt", o."cancelledById", o."cancelReason"
FROM "ProductionOrder" o WHERE o."number" IS NOT NULL;
