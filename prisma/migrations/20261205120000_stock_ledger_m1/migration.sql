-- T06 migration M1 (owner-approved Q5 and Q7, 5 Dec 2026).

-- Who posted a line: a person, or the Moppo agent acting for that person.
CREATE TYPE "MovementSource" AS ENUM ('USER', 'AGENT');
ALTER TABLE "StockMovement" ADD COLUMN "agentId" TEXT,
ADD COLUMN "source" "MovementSource" NOT NULL DEFAULT 'USER';

-- Ledger pages read newest first per item.
DROP INDEX "StockMovement_companyId_itemId_warehouseId_idx";
CREATE INDEX "StockMovement_companyId_itemId_createdAt_id_idx" ON "StockMovement"("companyId", "itemId", "createdAt", "id");

-- A zero line means nothing.
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_quantity_not_zero" CHECK ("quantity" <> 0);

-- Stored on-hand per item and warehouse; never below zero.
CREATE TABLE "StockBalance" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "lastMovementAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockBalance_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StockBalance_quantity_not_negative" CHECK ("quantity" >= 0)
);
CREATE UNIQUE INDEX "StockBalance_companyId_itemId_warehouseId_key" ON "StockBalance"("companyId", "itemId", "warehouseId");
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill from the existing lines (none on 5 Dec 2026). A negative sum fails the
-- CHECK above and stops the migration, which is the safe outcome.
INSERT INTO "StockBalance" ("id", "companyId", "itemId", "warehouseId", "quantity", "lastMovementAt", "updatedAt")
SELECT gen_random_uuid()::text, "companyId", "itemId", "warehouseId", SUM("quantity"), MAX("createdAt"), CURRENT_TIMESTAMP
FROM "StockMovement"
GROUP BY "companyId", "itemId", "warehouseId";

-- Append-only: every fix is a new line.
CREATE FUNCTION "stock_movement_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'StockMovement is append-only: % is not allowed. Post a new line instead.', TG_OP;
END;
$$;
CREATE TRIGGER "StockMovement_no_update_delete" BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION "stock_movement_append_only"();
CREATE TRIGGER "StockMovement_no_truncate" BEFORE TRUNCATE ON "StockMovement"
  FOR EACH STATEMENT EXECUTE FUNCTION "stock_movement_append_only"();
