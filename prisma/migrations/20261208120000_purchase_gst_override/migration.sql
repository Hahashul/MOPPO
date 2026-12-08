-- T07 (owner-approved 8 Dec 2026): GST as printed on the supplier's bill, and
-- lines whose GST can't be claimed. Additive; existing lines stay claimable.
ALTER TABLE "Purchase" ADD COLUMN     "billCgst" DECIMAL(14,2),
ADD COLUMN     "billSgst" DECIMAL(14,2),
ADD COLUMN     "billIgst" DECIMAL(14,2);

ALTER TABLE "PurchaseLine" ADD COLUMN     "gstNotClaimable" BOOLEAN NOT NULL DEFAULT false;
