-- Cost price is money: 2 decimals, like the selling price (owner, 4 Dec 2026).
-- Checked before: no item had a cost price with more than 2 decimals.
ALTER TABLE "Item" ALTER COLUMN "costPrice" SET DATA TYPE DECIMAL(14,2);
