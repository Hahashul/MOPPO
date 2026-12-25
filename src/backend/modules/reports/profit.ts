import { Prisma } from "@prisma/client";
import type { db } from "@/backend/database/db";
import { REF } from "@/backend/modules/sales/schema";

// Gross profit from the cost saved on the stock movements of each sale, net of credit and
// debit notes. The dashboard card and the profit report both read these rows, so they agree.

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

/** One invoice line, or one note line against an invoice (dated by the note). */
export type ProfitRow = {
  note: boolean;
  date: Date;
  invoiceId: string;
  contactId: string;
  customer: string;
  itemId: string;
  itemName: string;
  quantity: Decimal; // goods that went out; a return takes back
  sales: Decimal; // before tax
  cost: Decimal;
  missing: boolean; // the invoice has a stock line with no saved cost: left out whole
};

export function profitRows(client: ReturnType<typeof db>, co: string, from: string, to: string) {
  // the movements the invoice stands on now: an amendment replaces the earlier ones
  const current = Prisma.sql`m."companyId" = ${co} AND m."refId" = s.id AND (
    (s."amendCount" = 0 AND m."refType" = ${REF.SALE})
    OR (s."amendCount" > 0 AND m."refType" = ${REF.AMEND} AND starts_with(m."idempotencyKey", ${`${REF.AMEND}:`} || s.id || ':' || s."amendCount" || ':')))`;
  return client.$queryRaw<ProfitRow[]>`
    SELECT false AS note, s."invoiceDate" AS date, s.id AS "invoiceId", s."contactId", ct.name AS customer, l."itemId", l."itemName",
      l.quantity, l."taxableAmount" AS sales, COALESCE(c.cost, 0) AS cost,
      EXISTS (SELECT 1 FROM "StockMovement" m WHERE ${current} AND m."unitCost" IS NULL) AS missing
    FROM "Sale" s
    JOIN "Contact" ct ON ct.id = s."contactId"
    JOIN "SaleLine" l ON l."saleId" = s.id AND l."companyId" = ${co}
    LEFT JOIN LATERAL (
      SELECT SUM(-m.quantity * m."unitCost") AS cost FROM "StockMovement" m
      WHERE ${current} AND substring(m."idempotencyKey" from '[0-9]+$')::int = l."lineNo"
    ) c ON true
    WHERE s."companyId" = ${co} AND s.status = 'ISSUED' AND s."invoiceDate" BETWEEN ${from}::date AND ${to}::date
    UNION ALL
    -- a damaged return gives the money back and keeps the cost, as a loss
    SELECT true, n.date, s.id, s."contactId", ct.name, l."itemId", l."itemName",
      CASE WHEN n.kind = 'SALE_CREDIT' AND l.condition <> 'NO_GOODS' THEN -l.quantity ELSE 0 END,
      CASE WHEN n.kind = 'SALE_CREDIT' THEN -l."taxableAmount" ELSE l."taxableAmount" END,
      CASE WHEN n.kind = 'SALE_CREDIT' AND l.condition = 'GOOD' THEN -l.quantity * COALESCE(l."unitCost", 0) ELSE 0 END,
      EXISTS (SELECT 1 FROM "StockMovement" m WHERE ${current} AND m."unitCost" IS NULL)
    FROM "Note" n
    JOIN "Sale" s ON s.id = n."saleId" AND s."companyId" = ${co} AND s.status = 'ISSUED'
    JOIN "Contact" ct ON ct.id = s."contactId"
    JOIN "NoteLine" l ON l."noteId" = n.id AND l."companyId" = ${co}
    WHERE n."companyId" = ${co} AND n.status = 'ACTIVE' AND n.kind IN ('SALE_CREDIT', 'SALE_DEBIT') AND n.date BETWEEN ${from}::date AND ${to}::date`;
}

/** Totals of some rows. `invoices` and `covered` count invoices, not notes; `any`: something has a known cost. */
export function profitOf(rows: ProfitRow[]) {
  let sales = new Decimal(0);
  let cost = new Decimal(0);
  let any = false;
  const all = new Set<string>();
  const covered = new Set<string>();
  for (const r of rows) {
    if (!r.note) all.add(r.invoiceId);
    if (r.missing) continue;
    any = true;
    if (!r.note) covered.add(r.invoiceId);
    sales = sales.plus(r.sales);
    cost = cost.plus(r.cost);
  }
  const amount = sales.minus(cost);
  const marginPercent = sales.isZero() ? 0 : Math.round(amount.div(sales).times(100).toNumber());
  return { sales, cost, amount, marginPercent, covered: covered.size, invoices: all.size, any };
}
