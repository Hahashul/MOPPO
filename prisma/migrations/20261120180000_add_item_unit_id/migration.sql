-- T04: Item.unit becomes a foreign key to Unit, with the display name kept.
-- Hand-written because the owner has not approved running migrations on Neon yet.

-- 1. Pre-flight check: abort if two units in one company differ only by case.
--    Ambiguous names would make the backfill pick a unit arbitrarily.
DO $$
DECLARE
  r record;
  msg text := '';
BEGIN
  FOR r IN
    SELECT "companyId", lower("name") AS name, count(*) AS n
    FROM "Unit"
    GROUP BY 1, 2
    HAVING count(*) > 1
  LOOP
    msg := msg || format('%s / %s (%s rows); ', r."companyId", r.name, r.n);
  END LOOP;
  IF msg <> '' THEN
    RAISE EXCEPTION 'T04 aborted: duplicate case-insensitive unit names: %', msg;
  END IF;
END $$;

-- 2. Nullable first so existing rows survive the backfill.
ALTER TABLE "Item" ADD COLUMN "unitId" TEXT;

-- 3. Create a Unit for every distinct item unit text that has no case-insensitive match.
INSERT INTO "Unit" ("id", "companyId", "name", "sortOrder", "isActive", "createdAt")
SELECT gen_random_uuid()::text, src."companyId", src."unit", 0, true, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (i."companyId", lower(i."unit"))
    i."companyId", i."unit"
  FROM "Item" i
  WHERE NOT EXISTS (
    SELECT 1 FROM "Unit" u
    WHERE u."companyId" = i."companyId"
      AND lower(u."name") = lower(i."unit")
  )
  ORDER BY i."companyId", lower(i."unit"), i."unit"
) src;

-- 4. Point every item at its case-insensitive unit match.
UPDATE "Item" i
SET "unitId" = u."id"
FROM "Unit" u
WHERE u."companyId" = i."companyId"
  AND lower(u."name") = lower(i."unit")
  AND i."unitId" IS NULL;

-- 5. Safety net: anything still unlinked gets a 'pcs' unit for its company.
INSERT INTO "Unit" ("id", "companyId", "name", "sortOrder", "isActive", "createdAt")
SELECT gen_random_uuid()::text, i."companyId", 'pcs', 0, true, CURRENT_TIMESTAMP
FROM "Item" i
WHERE i."unitId" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Unit" u
    WHERE u."companyId" = i."companyId"
      AND lower(u."name") = 'pcs'
  )
GROUP BY i."companyId";

UPDATE "Item" i
SET "unitId" = u."id"
FROM "Unit" u
WHERE u."companyId" = i."companyId"
  AND lower(u."name") = 'pcs'
  AND i."unitId" IS NULL;

-- 6. Enforce the relation. ON DELETE RESTRICT is the "unit in use" guarantee.
ALTER TABLE "Item" ALTER COLUMN "unitId" SET NOT NULL;

ALTER TABLE "Item"
  ADD CONSTRAINT "Item_unitId_fkey"
  FOREIGN KEY ("unitId") REFERENCES "Unit"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Item_companyId_unitId_idx" ON "Item"("companyId", "unitId");
