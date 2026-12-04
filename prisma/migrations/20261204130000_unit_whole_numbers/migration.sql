-- "Whole numbers only" per unit (owner, 4 Dec 2026): a piece can't be half.
ALTER TABLE "Unit" ADD COLUMN "wholeNumbers" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: clear count units only, and never one that already holds a decimal
-- reorder level or stock quantity. Everything else stays off.
UPDATE "Unit" u SET "wholeNumbers" = true
WHERE lower(u.name) IN ('piece', 'pieces', 'pc', 'pcs', 'nos', 'no', 'number', 'numbers',
                        'box', 'boxes', 'set', 'sets', 'pair', 'pairs', 'dozen', 'doz',
                        'each', 'ea', 'unit', 'units', 'pack', 'packs', 'packet', 'packets')
  AND NOT EXISTS (SELECT 1 FROM "Item" i
                  WHERE i."unitId" = u.id AND i."reorderLevel" <> trunc(i."reorderLevel"))
  AND NOT EXISTS (SELECT 1 FROM "StockMovement" m JOIN "Item" i ON i.id = m."itemId"
                  WHERE i."unitId" = u.id AND m.quantity <> trunc(m.quantity));
