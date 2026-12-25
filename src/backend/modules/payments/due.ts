import { Prisma } from "@prisma/client";
import { DEFAULT_DUE_DAYS } from "@/backend/lib/due";
import type { StockTx } from "@/backend/modules/stock/service";
import type { Direction, DocumentPayment, Mode } from "./schema";

// What an invoice or bill has been paid, credited and debited, and so what is still due:
// total + debit notes - allocations (payments and credit notes), never below 0. Opening dues (money
// owed from before Moppo) are a third kind of document: payments only, no notes. Shared by the
// payments, notes, sale, purchase, report and dashboard code, so all of them agree.

type Decimal = Prisma.Decimal;
export type DocKind = "SALE" | "PURCHASE" | "OPENING";

const COLUMN = { SALE: Prisma.raw(`"saleId"`), PURCHASE: Prisma.raw(`"purchaseId"`), OPENING: Prisma.raw(`"openingDueId"`) };

/** Money paid and credit used on a document, the value of its debit notes, and how many active notes it has. */
export type Settled = { paid: Decimal; credited: Decimal; debits: Decimal; notes: number };

const ZERO = new Prisma.Decimal(0);
export const NOTHING: Settled = { paid: ZERO, credited: ZERO, debits: ZERO, notes: 0 };

export function dueOf(total: Decimal, s: Settled = NOTHING): Decimal {
  const due = total.plus(s.debits).minus(s.paid).minus(s.credited);
  return due.gt(0) ? due : ZERO;
}

/** "credited": nothing due and no money paid, a credit note took it all. */
export type PayState = "paid" | "part" | "unpaid" | "credited";
export function payStateOf(total: Decimal, s: Settled = NOTHING): PayState {
  if (dueOf(total, s).isZero()) return s.paid.isZero() && s.credited.gt(0) ? "credited" : "paid";
  return s.paid.gt(0) ? "part" : "unpaid";
}

/** One row per document that has an allocation or an active note: paid, credited, debits, notes. */
function settledSql(co: string, kind: DocKind, ids?: string[]) {
  const col = COLUMN[kind];
  const only = ids ? Prisma.sql`AND ${col} = ANY(${ids})` : Prisma.sql`AND ${col} IS NOT NULL`;
  const notes = kind === "OPENING" ? Prisma.empty : Prisma.sql`
      UNION ALL
      SELECT ${col}, 0, 0, CASE WHEN kind = 'SALE_DEBIT' THEN total ELSE 0 END, 1
      FROM "Note" WHERE "companyId" = ${co} ${only} AND status = 'ACTIVE'`;
  return Prisma.sql`
    SELECT id, SUM(paid) AS paid, SUM(credited) AS credited, SUM(debits) AS debits, SUM(notes)::int AS notes FROM (
      SELECT ${col} AS id, CASE WHEN "paymentId" IS NOT NULL THEN amount ELSE 0 END AS paid,
        CASE WHEN "noteId" IS NOT NULL THEN amount ELSE 0 END AS credited, 0::numeric AS debits, 0 AS notes
      FROM "PaymentAllocation" WHERE "companyId" = ${co} ${only} AND "removedAt" IS NULL ${notes}
    ) x GROUP BY id`;
}

/** What is settled per document. A document with nothing on it is not in the map (dueOf takes that as nothing). */
export async function settledOn(tx: StockTx, companyId: string, kind: DocKind, ids: string[]): Promise<Map<string, Settled>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.$queryRaw<(Settled & { id: string })[]>(settledSql(companyId, kind, ids));
  return new Map(rows.map((r) => [r.id, { paid: r.paid, credited: r.credited, debits: r.debits, notes: r.notes }]));
}

/** Paid, credited, debit notes, due and the active payments on one document, for its view. */
export async function paymentSummary(tx: StockTx, companyId: string, kind: DocKind, id: string, total: Decimal) {
  const [payments, settled] = await Promise.all([paymentsOn(tx, companyId, kind, id), settledOn(tx, companyId, kind, [id])]);
  const s = settled.get(id) ?? NOTHING;
  return { paid: s.paid.toString(), credited: s.credited.toString(), debitNotes: s.debits.toString(), due: dueOf(total, s).toString(), payments };
}

/** The numbers of notes whose credit sits on this document. */
export async function creditsOn(tx: StockTx, companyId: string, kind: DocKind, id: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ number: string }[]>`
    SELECT DISTINCT n.number FROM "PaymentAllocation" a JOIN "Note" n ON n.id = a."noteId"
    WHERE a."companyId" = ${companyId} AND a.${COLUMN[kind]} = ${id} AND a."removedAt" IS NULL ORDER BY n.number`;
  return rows.map((r) => r.number);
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

export type OpenDoc = {
  id: string; kind: DocKind; number: string; billNo: string | null; contactId: string; date: Date; total: Decimal; paid: Decimal; credited: Decimal; debits: Decimal;
};

/** What a row of openSource still owes. */
const LEFT = Prisma.raw(`(s.total + s.debits - s.paid - s.credited)`);

/**
 * The documents that still owe something (FROM and WHERE): invoices or bills, and opening dues. Read by the
 * open-document list, the due list and the ageing sums so all of them agree on "open".
 */
function openSource(co: string, d: Direction, contactId?: string) {
  const sale = d === "RECEIVED";
  const who = Prisma.raw(sale ? `s."contactId"` : `s."supplierId"`);
  const of = (column: Prisma.Sql) => (contactId ? Prisma.sql`AND ${column} = ${contactId}` : Prisma.empty);
  const sums = Prisma.raw(`COALESCE(a.paid, 0) AS paid, COALESCE(a.credited, 0) AS credited, COALESCE(a.debits, 0) AS debits`);
  return Prisma.sql`FROM (
      SELECT ${Prisma.raw(sale ? `'SALE'` : `'PURCHASE'`)} AS kind, s.id, s.number, ${Prisma.raw(sale ? `NULL` : `s."billNo"`)} AS "billNo", ${who} AS "contactId",
        ${Prisma.raw(sale ? `s."buyerName"` : `s."supplierName"`)} AS name, ${Prisma.raw(sale ? `s."invoiceDate"` : `s."billDate"`)} AS date, s."dueDate", s.total, ${sums}
      FROM ${Prisma.raw(sale ? `"Sale"` : `"Purchase"`)} s LEFT JOIN (${settledSql(co, sale ? "SALE" : "PURCHASE")}) a ON a.id = s.id
      WHERE s."companyId" = ${co} AND s.status = ${Prisma.raw(sale ? `'ISSUED'` : `'RECEIVED'`)} ${of(who)}
      UNION ALL
      SELECT 'OPENING', s.id, s."billNo", NULL, s."contactId", c.name, s."billDate", s."dueDate", s.amount, ${sums}
      FROM "OpeningDue" s JOIN "Contact" c ON c.id = s."contactId" LEFT JOIN (${settledSql(co, "OPENING")}) a ON a.id = s.id
      WHERE s."companyId" = ${co} AND s.direction = ${d}::"PaymentDirection" AND s.status = 'ACTIVE' ${of(Prisma.raw(`s."contactId"`))}
    ) s WHERE ${LEFT} > 0`;
}

/**
 * Invoices (RECEIVED) or bills (PAID), with opening dues, that still owe something, with what is settled on each, oldest first.
 * The one place "open" is worked out: payments, balances and the ageing reports all read it.
 */
export async function openDocuments(tx: StockTx, co: string, d: Direction, contactId?: string): Promise<OpenDoc[]> {
  return tx.$queryRaw<OpenDoc[]>`
    SELECT s.kind, s.id, s.number, s."billNo", s."contactId", s.date, s.total, s.paid, s.credited, s.debits
    ${openSource(co, d, contactId)} ORDER BY s.date, s.number, s.id`;
}

export type DueDoc = { id: string; kind: DocKind; contactId: string; number: string; name: string; dueDay: string; owed: Decimal };

/**
 * Open invoices or bills (and opening dues) that fall due on or before `upTo` (YYYY-MM-DD), the longest waiting first. The due day is
 * the one in lib/due.ts. The dashboard figures and the `due` list filters both read this, so they always agree.
 */
export async function openWithDue(tx: StockTx, co: string, d: Direction, upTo: string): Promise<DueDoc[]> {
  const due = Prisma.sql`COALESCE(s."dueDate", s.date + ${DEFAULT_DUE_DAYS}::int)`;
  return tx.$queryRaw<DueDoc[]>`
    SELECT s.kind, s.id, s."contactId", s.number, s.name, to_char(${due}, 'YYYY-MM-DD') AS "dueDay", ${LEFT} AS owed
    ${openSource(co, d)} AND ${due} <= ${upTo}::date ORDER BY ${due}, s.number, s.id`;
}

/** What is still owed per contact, split by days since the document date as of `today` (ageing: 0 to 30, 31 to 60, 61 to 90, over 90; a future date counts as the first). */
export async function openByAge(tx: StockTx, co: string, d: Direction, today: string, contactId?: string) {
  const age = Prisma.sql`${today}::date - s.date`;
  return tx.$queryRaw<{ contactId: string; b0_30: Decimal; b31_60: Decimal; b61_90: Decimal; b90plus: Decimal }[]>`
    SELECT s."contactId",
      COALESCE(SUM(${LEFT}) FILTER (WHERE ${age} <= 30), 0) AS "b0_30",
      COALESCE(SUM(${LEFT}) FILTER (WHERE ${age} BETWEEN 31 AND 60), 0) AS "b31_60",
      COALESCE(SUM(${LEFT}) FILTER (WHERE ${age} BETWEEN 61 AND 90), 0) AS "b61_90",
      COALESCE(SUM(${LEFT}) FILTER (WHERE ${age} > 90), 0) AS "b90plus"
    ${openSource(co, d, contactId)} GROUP BY s."contactId"`;
}

/**
 * Unused money per contact: payments not yet matched plus credit notes (or, for suppliers,
 * returns) not used. `notes` is the part of `total` that comes from notes.
 */
export async function onAccountOf(tx: StockTx, co: string, d: Direction, contactId?: string): Promise<Map<string, { total: Decimal; notes: Decimal }>> {
  const mine = contactId ? Prisma.sql`AND x."contactId" = ${contactId}` : Prisma.empty;
  const used = (col: "paymentId" | "noteId") => Prisma.sql`(SELECT ${Prisma.raw(`"${col}"`)} AS id, SUM(amount) AS used FROM "PaymentAllocation"
    WHERE "companyId" = ${co} AND ${Prisma.raw(`"${col}"`)} IS NOT NULL AND "removedAt" IS NULL GROUP BY 1)`;
  const rows = await tx.$queryRaw<{ id: string; total: Decimal; notes: Decimal }[]>`
    SELECT "contactId" AS id, SUM(free) AS total, COALESCE(SUM(free) FILTER (WHERE note), 0) AS notes FROM (
      SELECT x."contactId", x.amount - COALESCE(a.used, 0) AS free, false AS note
      FROM "Payment" x LEFT JOIN ${used("paymentId")} a ON a.id = x.id
      WHERE x."companyId" = ${co} AND x.direction = ${d}::"PaymentDirection" AND x.status = 'ACTIVE' AND NOT x."isRefund" ${mine}
      UNION ALL
      SELECT x."contactId", x.total - COALESCE(a.used, 0), true
      FROM "Note" x LEFT JOIN ${used("noteId")} a ON a.id = x.id
      WHERE x."companyId" = ${co} AND x.kind = ${d === "RECEIVED" ? "SALE_CREDIT" : "PURCHASE_RETURN"}::"NoteKind" AND x.status = 'ACTIVE' ${mine}
    ) y GROUP BY "contactId"`;
  return new Map(rows.map((r) => [r.id, { total: r.total, notes: r.notes }]));
}

/** What an invoice row joined to settledSql as `a` still owes. */
const OWED = Prisma.raw(`(s.total + COALESCE(a.debits, 0) - COALESCE(a.paid, 0) - COALESCE(a.credited, 0))`);

/** The ids of issued invoices in one pay state; the same rule as payStateOf. */
export async function salesByPayment(tx: StockTx, companyId: string, state: PayState): Promise<string[]> {
  const due = OWED;
  const match = {
    paid: Prisma.sql`${due} <= 0 AND (COALESCE(a.paid, 0) > 0 OR COALESCE(a.credited, 0) = 0)`,
    credited: Prisma.sql`${due} <= 0 AND COALESCE(a.paid, 0) = 0 AND a.credited > 0`,
    part: Prisma.sql`${due} > 0 AND a.paid > 0`,
    unpaid: Prisma.sql`${due} > 0 AND COALESCE(a.paid, 0) = 0`,
  }[state];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM "Sale" s LEFT JOIN (${settledSql(companyId, "SALE")}) a ON a.id = s.id
    WHERE s."companyId" = ${companyId} AND s.status = 'ISSUED' AND ${match}`;
  return rows.map((r) => r.id);
}
