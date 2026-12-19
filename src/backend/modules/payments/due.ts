import { Prisma } from "@prisma/client";
import type { StockTx } from "@/backend/modules/stock/service";
import type { DocumentPayment, Mode } from "./schema";

// What an invoice or bill has been paid: the active allocations on it. Shared by
// the payments service and the sale and purchase services, so every screen and
// every rule reads "paid" and "due" from one place.

type Decimal = Prisma.Decimal;
export type DocKind = "SALE" | "PURCHASE";

const COLUMN = { SALE: Prisma.raw(`"saleId"`), PURCHASE: Prisma.raw(`"purchaseId"`) };

/** Paid so far per document (active allocations only). Documents with nothing paid are not in the map. */
export async function paidOn(tx: StockTx, companyId: string, kind: DocKind, ids: string[]): Promise<Map<string, Decimal>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ id: string; paid: Decimal }[]>`
    SELECT ${COLUMN[kind]} AS id, SUM(amount) AS paid FROM "PaymentAllocation"
    WHERE "companyId" = ${companyId} AND ${COLUMN[kind]} = ANY(${ids}) AND "removedAt" IS NULL
    GROUP BY ${COLUMN[kind]}`;
  return new Map(rows.map((r) => [r.id, r.paid]));
}

/** Paid, due and the active payments on one document, for its view. */
export async function paymentSummary(tx: StockTx, companyId: string, kind: DocKind, id: string, total: Decimal) {
  const payments = await paymentsOn(tx, companyId, kind, id);
  const paid = payments.reduce((a, p) => a.plus(p.amount), new Prisma.Decimal(0));
  return { paid: paid.toString(), due: total.minus(paid).toString(), payments };
}

/** The active payments on one document, oldest first. */
export async function paymentsOn(tx: StockTx, companyId: string, kind: DocKind, id: string): Promise<DocumentPayment[]> {
  const rows = await tx.$queryRaw<{ allocationId: string; paymentId: string; number: string; paidOn: Date; mode: string; amount: Decimal }[]>`
    SELECT a.id AS "allocationId", p.id AS "paymentId", p.number, p."paidOn", p.mode::text AS mode, a.amount
    FROM "PaymentAllocation" a JOIN "Payment" p ON p.id = a."paymentId"
    WHERE a."companyId" = ${companyId} AND a.${COLUMN[kind]} = ${id} AND a."removedAt" IS NULL
    ORDER BY p."paidOn", p.number`;
  return rows.map((r) => ({
    allocationId: r.allocationId, paymentId: r.paymentId, number: r.number, paidOn: r.paidOn.toISOString().slice(0, 10),
    mode: r.mode as Mode, amount: r.amount.toString(),
  }));
}
