-- One live invoice per quotation / challan: index only the invoices made from one. Without the
-- IS NOT NULL the index held every draft and issued invoice of every company, and the planner
-- picked it for company reports ahead of the companyId indexes.
DROP INDEX "Sale_one_live_per_quotation";
CREATE UNIQUE INDEX "Sale_one_live_per_quotation" ON "Sale"("quotationId") WHERE "quotationId" IS NOT NULL AND "status" IN ('DRAFT', 'ISSUED');

DROP INDEX "Sale_one_live_per_challan";
CREATE UNIQUE INDEX "Sale_one_live_per_challan" ON "Sale"("challanId") WHERE "challanId" IS NOT NULL AND "status" IN ('DRAFT', 'ISSUED');
