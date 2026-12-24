import { Prisma } from "@prisma/client";
import { DEFAULT_DUE_DAYS } from "@/backend/lib/due";
import type { StockTx } from "@/backend/modules/stock/service";
import type { Direction, DocumentPayment, Mode } from "./schema";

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

export type OpenDoc = { id: string; number: string; billNo: string | null; contactId: string; date: Date; total: Decimal; paid: Decimal };

/** The documents that still owe something (FROM and WHERE), read by the open-document list and the ageing sums so both agree on "open". */
function openSource(co: string, d: Direction, contactId?: string) {
  const sale = d === "RECEIVED";
  const col = sale ? COLUMN.SALE : COLUMN.PURCHASE;
  const who = Prisma.raw(sale ? `s."contactId"` : `s."supplierId"`);
  const date = Prisma.raw(sale ? `s."invoiceDate"` : `s."billDate"`);
  const paid = Prisma.sql`(SELECT ${col} AS id, SUM(amount) AS paid FROM "PaymentAllocation"
    WHERE "companyId" = ${co} AND ${col} IS NOT NULL AND "removedAt" IS NULL GROUP BY ${col})`;
  const from = Prisma.sql`FROM ${Prisma.raw(sale ? `"Sale"` : `"Purchase"`)} s LEFT JOIN ${paid} a ON a.id = s.id
    WHERE s."companyId" = ${co} AND s.status = ${Prisma.raw(sale ? `'ISSUED'` : `'RECEIVED'`)} AND s.total > COALESCE(a.paid, 0)
    ${contactId ? Prisma.sql`AND ${who} = ${contactId}` : Prisma.empty}`;
  return { from, who, date, billNo: Prisma.raw(sale ? `NULL` : `s."billNo"`) };
}

/**
 * Invoices (RECEIVED) or bills (PAID) that still owe something, with what is paid on each, oldest first.
 * The one place "open" is worked out: payments, balances and the ageing reports all read it.
 */
export async function openDocuments(tx: StockTx, co: string, d: Direction, contactId?: string): Promise<OpenDoc[]> {
  const o = openSource(co, d, contactId);
  return tx.$queryRaw<OpenDoc[]>`
    SELECT s.id, s.number, ${o.billNo} AS "billNo", ${o.who} AS "contactId", ${o.date} AS date, s.total, COALESCE(a.paid, 0) AS paid
    ${o.from} ORDER BY ${o.date}, s.number, s.id`;
}

export type DueDoc = { id: string; number: string; name: string; dueDay: string; owed: Decimal };

/**
 * Open invoices or bills that fall due on or before `upTo` (YYYY-MM-DD), the longest waiting first. The due day is the
 * one in lib/due.ts. The dashboard figures and the `due` list filters both read this, so they always agree.
 */
export async function openWithDue(tx: StockTx, co: string, d: Direction, upTo: string): Promise<DueDoc[]> {
  const o = openSource(co, d);
  const due = Prisma.sql`COALESCE(s."dueDate", ${o.date} + ${DEFAULT_DUE_DAYS}::int)`;
  const name = Prisma.raw(d === "RECEIVED" ? `s."buyerName"` : `s."supplierName"`);
  return tx.$queryRaw<DueDoc[]>`
    SELECT s.id, s.number, ${name} AS name, to_char(${due}, 'YYYY-MM-DD') AS "dueDay", s.total - COALESCE(a.paid, 0) AS owed
    ${o.from} AND ${due} <= ${upTo}::date ORDER BY ${due}, s.number, s.id`;
}

/** What is still owed per contact, split by days since the document date as of `today` (ageing: 0 to 30, 31 to 60, 61 to 90, over 90; a future date counts as the first). */
export async function openByAge(tx: StockTx, co: string, d: Direction, today: string, contactId?: string) {
  const o = openSource(co, d, contactId);
  const age = Prisma.sql`${today}::date - ${o.date}`;
  const owed = Prisma.sql`s.total - COALESCE(a.paid, 0)`;
  return tx.$queryRaw<{ contactId: string; b0_30: Decimal; b31_60: Decimal; b61_90: Decimal; b90plus: Decimal }[]>`
    SELECT ${o.who} AS "contactId",
      COALESCE(SUM(${owed}) FILTER (WHERE ${age} <= 30), 0) AS "b0_30",
      COALESCE(SUM(${owed}) FILTER (WHERE ${age} BETWEEN 31 AND 60), 0) AS "b31_60",
      COALESCE(SUM(${owed}) FILTER (WHERE ${age} BETWEEN 61 AND 90), 0) AS "b61_90",
      COALESCE(SUM(${owed}) FILTER (WHERE ${age} > 90), 0) AS "b90plus"
    ${o.from} GROUP BY ${o.who}`;
}

/** Money received or paid but not yet allocated, per contact (active payments only). */
export async function onAccountOf(tx: StockTx, co: string, d: Direction, contactId?: string): Promise<Map<string, Decimal>> {
  const mine = contactId ? Prisma.sql`AND p."contactId" = ${contactId}` : Prisma.empty;
  const rows = await tx.$queryRaw<{ id: string; onAccount: Decimal }[]>`
    SELECT p."contactId" AS id, SUM(p.amount - COALESCE(a.allocated, 0)) AS "onAccount"
    FROM "Payment" p
    LEFT JOIN (SELECT "paymentId", SUM(amount) AS allocated FROM "PaymentAllocation"
      WHERE "companyId" = ${co} AND "removedAt" IS NULL GROUP BY "paymentId") a ON a."paymentId" = p.id
    WHERE p."companyId" = ${co} AND p.direction = ${d}::"PaymentDirection" AND p.status = 'ACTIVE' ${mine}
    GROUP BY p."contactId"`;
  return new Map(rows.map((r) => [r.id, r.onAccount]));
}

/** The ids of issued invoices that are paid in full, part paid or unpaid, by their active allocations. */
export async function salesByPayment(tx: StockTx, companyId: string, state: "paid" | "part" | "unpaid"): Promise<string[]> {
  const match = {
    paid: Prisma.sql`COALESCE(a.paid, 0) >= s.total`,
    part: Prisma.sql`a.paid > 0 AND a.paid < s.total`,
    unpaid: Prisma.sql`COALESCE(a.paid, 0) = 0 AND s.total > 0`,
  }[state];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM "Sale" s
    LEFT JOIN (SELECT "saleId" AS id, SUM(amount) AS paid FROM "PaymentAllocation"
      WHERE "companyId" = ${companyId} AND "saleId" IS NOT NULL AND "removedAt" IS NULL GROUP BY "saleId") a ON a.id = s.id
    WHERE s."companyId" = ${companyId} AND s.status = 'ISSUED' AND ${match}`;
  return rows.map((r) => r.id);
}
