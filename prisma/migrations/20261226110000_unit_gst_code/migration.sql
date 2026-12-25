-- Batch 6 (docs/FIX_ARCH_BATCH6.md): the official unit code used in the HSN summary.
-- Filled for known names only; Litre and Sheet stay blank until checked against the official list.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "Unit" ADD COLUMN "gstCode" TEXT;

UPDATE "Unit" SET "gstCode" = CASE lower("name")
  WHEN 'piece' THEN 'PCS' WHEN 'pcs' THEN 'PCS' WHEN 'nos' THEN 'NOS' WHEN 'set' THEN 'SET' WHEN 'box' THEN 'BOX'
  WHEN 'metre' THEN 'MTR' WHEN 'roll' THEN 'ROL' WHEN 'kilogram' THEN 'KGS' WHEN 'kg' THEN 'KGS' WHEN 'dozen' THEN 'DOZ' END
WHERE lower("name") IN ('piece', 'pcs', 'nos', 'set', 'box', 'metre', 'roll', 'kilogram', 'kg', 'dozen');
