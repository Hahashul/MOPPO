-- Case-insensitive A-Z for contact and item names (alpha, Bravo, Charlie).
-- "und-x-icu" is deterministic: equality and stored data are unchanged.
-- Neither column has an index or constraint, so nothing else is rebuilt.
ALTER TABLE "Contact" ALTER COLUMN "name" SET DATA TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "Item" ALTER COLUMN "name" SET DATA TYPE TEXT COLLATE "und-x-icu";
