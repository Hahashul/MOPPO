-- T12: delete company (hide at once, erase after 30 days). docs/T12_PLAN.md section 13.3.
ALTER TABLE "Company" ADD COLUMN "deletedAt" TIMESTAMP(3), ADD COLUMN "deletedById" TEXT;

CREATE TABLE "CompanyWipe" (
  "companyId" TEXT NOT NULL,
  "deletedAt" TIMESTAMP(3) NOT NULL,
  "deletedById" TEXT,
  "wipedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompanyWipe_pkey" PRIMARY KEY ("companyId")
);

-- Stock lines stay append-only. The one exception: deleting the lines of a company
-- that was deleted more than 30 days ago. Update and truncate are always refused.
CREATE OR REPLACE FUNCTION "stock_movement_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "Company" WHERE id = OLD."companyId" AND "deletedAt" < (now() AT TIME ZONE 'UTC') - interval '30 days') THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'StockMovement is append-only: % is not allowed. Post a new line instead.', TG_OP;
END;
$$;
