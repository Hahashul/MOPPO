import { prisma } from "@/backend/database/db";

// Erases a company 30 days after it was deleted (docs/T12_PLAN.md 13.5). This is the only
// code that removes issued invoices and stock lines. No request can name a company.

/** false when the company is not due: not deleted, restored, or deleted under 30 days ago. */
export function wipeCompany(companyId: string): Promise<boolean> {
  return prisma.$transaction(
    async (tx) => {
      // The row lock makes a restore at the same moment wait, or win. The same 30 days as the StockMovement trigger.
      const [due] = await tx.$queryRaw<{ deletedAt: Date; deletedById: string | null }[]>`
        SELECT "deletedAt", "deletedById" FROM "Company"
        WHERE id = ${companyId} AND "deletedAt" < (now() AT TIME ZONE 'UTC') - interval '30 days'
        FOR UPDATE`;
      if (!due) return false;
      await tx.companyWipe.create({ data: { companyId, deletedAt: due.deletedAt, deletedById: due.deletedById } });

      // Children before parents: these point at each other or at Company with ON DELETE RESTRICT.
      const where = { where: { companyId } };
      await tx.paymentAllocation.deleteMany(where);
      await tx.noteLine.deleteMany(where);
      await tx.note.deleteMany(where);
      await tx.openingDue.deleteMany(where);
      await tx.moneyEntry.deleteMany(where);
      await tx.payment.deleteMany(where);
      await tx.moneyAccount.deleteMany(where);
      await tx.saleLine.deleteMany(where);
      await tx.sale.deleteMany(where);
      await tx.challanLine.deleteMany(where);
      await tx.challan.deleteMany(where);
      await tx.quotationLine.deleteMany(where);
      await tx.quotation.deleteMany(where);
      await tx.purchaseLine.deleteMany(where);
      await tx.purchase.deleteMany(where);
      await tx.purchaseOrderLine.deleteMany(where);
      await tx.purchaseOrder.deleteMany(where);
      await tx.productionRun.deleteMany(where);
      await tx.productionOrderLine.deleteMany(where);
      await tx.productionOrder.deleteMany(where);
      await tx.recipeLine.deleteMany(where);
      await tx.recipe.deleteMany(where);
      await tx.stockBalance.deleteMany(where);
      await tx.stockMovement.deleteMany(where);
      await tx.item.deleteMany(where);

      // Sign-ins that belong to this company only.
      await tx.user.deleteMany({ where: { AND: [{ memberships: { some: { companyId } } }, { memberships: { every: { companyId } } }] } });
      // Everything else goes with the company. A table missed above fails here and undoes it all.
      await tx.company.delete({ where: { id: companyId } });
      return true;
    },
    { timeout: 60_000 }
  );
}

/** The daily job. One company failing is logged by id and the next still runs. */
export async function wipeDueCompanies() {
  const due = await prisma.company.findMany({
    where: { deletedAt: { lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
    select: { id: true },
    orderBy: { deletedAt: "asc" },
  });
  const result = { wiped: 0, failed: 0 };
  for (const { id } of due) {
    try {
      if (await wipeCompany(id)) result.wiped++;
    } catch (e) {
      result.failed++;
      console.error(`company wipe failed for ${id}:`, e);
    }
  }
  return result;
}
