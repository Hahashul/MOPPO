-- Batch 8 (FIX_PLAN, docs/FIX_ARCH_BATCH3.md): refunds and set-off. No row is changed or deleted.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "Payment" ADD COLUMN "isRefund" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Payment" ADD COLUMN "setOffId" TEXT;
CREATE INDEX "Payment_companyId_setOffId_idx" ON "Payment"("companyId", "setOffId");

ALTER TABLE "PaymentAllocation" ADD COLUMN "refundId" TEXT;
CREATE INDEX "PaymentAllocation_refundId_idx" ON "PaymentAllocation"("refundId");
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written CHECK: the refund payment is the fourth kind of target.
ALTER TABLE "PaymentAllocation" DROP CONSTRAINT "PaymentAllocation_one_target";
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_one_target" CHECK (num_nonnulls("saleId", "purchaseId", "openingDueId", "refundId") = 1);
