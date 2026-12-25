import { Prisma } from "@prisma/client";
import type { db } from "@/backend/database/db";

// GST reports (batch 6, docs/FIX_ARCH_BATCH6.md). One source of rows, `salesLines`:
// lines of issued invoices plus lines of active sales notes, credit lines negative.
// Every sales money table and the sales half of the GST summary add up this source,
// so their totals always agree. Everything comes from what is frozen on the documents.

type Db = ReturnType<typeof db>;
type Range = { from: string; to: string };

/** An inter-state invoice to an unregistered buyer above this (with tax) is listed singly. Confirm with the accountant. */
export const LARGE_B2C = 100_000;

export const salesLines = (co: string, f: Range) => Prisma.sql`
  SELECT x.*,
    CASE WHEN x."supplyType" = 'NONE' THEN 'BOS'
         WHEN COALESCE(x.gstin, '') <> '' THEN 'B2B'
         WHEN x."supplyType" = 'INTER' AND x."invoiceTotal" > ${LARGE_B2C} THEN 'B2CL'
         ELSE 'B2CS' END AS class
  FROM (
    SELECT 'INVOICE' AS doc, s.id AS "docId", s.number, s."invoiceDate" AS date, NULL::text AS "originalNumber", s.total AS "docTotal",
      s."buyerName", s."buyerGstin" AS gstin, COALESCE(s."buyerStateCode", s."companyStateCode") AS state, s.total AS "invoiceTotal",
      s."supplyType"::text AS "supplyType", l."itemId", l."itemName", l.hsn, l."unitName", l."taxRate",
      l.quantity, l."taxableAmount" AS taxable, l.cgst, l.sgst, l.igst
    FROM "Sale" s JOIN "SaleLine" l ON l."saleId" = s.id AND l."companyId" = ${co}
    WHERE s."companyId" = ${co} AND s.status = 'ISSUED' AND s."invoiceDate" BETWEEN ${f.from}::date AND ${f.to}::date
    UNION ALL
    SELECT n.kind::text, n.id, n.number, n.date, s.number, n.total,
      n."partyName", s."buyerGstin", COALESCE(s."buyerStateCode", s."companyStateCode"), s.total,
      n."supplyType"::text, l."itemId", l."itemName", l.hsn, l."unitName", l."taxRate",
      CASE WHEN l.condition = 'NO_GOODS' THEN 0 ELSE l.quantity * g.sign END,
      l."taxableAmount" * g.sign, l.cgst * g.sign, l.sgst * g.sign, l.igst * g.sign
    FROM "Note" n
    JOIN "Sale" s ON s.id = n."saleId" AND s."companyId" = ${co}
    JOIN "NoteLine" l ON l."noteId" = n.id AND l."companyId" = ${co}
    CROSS JOIN LATERAL (SELECT CASE WHEN n.kind = 'SALE_CREDIT' THEN -1 ELSE 1 END AS sign) g
    WHERE n."companyId" = ${co} AND n.kind IN ('SALE_CREDIT', 'SALE_DEBIT') AND n.status = 'ACTIVE'
      AND n.date BETWEEN ${f.from}::date AND ${f.to}::date
  ) x`;

/**
 * The source with the HSN and unit code each line reports. HSN: the one on the line; if blank or too
 * short, the item's today ("fromItem"); else none. Unit code: by the line's unit name, or the item's
 * present unit when that name no longer exists.
 */
const coded = (co: string, f: Range, digits: number) => Prisma.sql`
  SELECT t.*,
    CASE WHEN length(btrim(COALESCE(t.hsn, ''))) >= ${digits} THEN btrim(t.hsn)
         WHEN length(btrim(COALESCE(i.hsn, ''))) >= ${digits} THEN btrim(i.hsn) END AS code,
    (length(btrim(COALESCE(t.hsn, ''))) < ${digits} AND length(btrim(COALESCE(i.hsn, ''))) >= ${digits}) AS "fromItem",
    CASE WHEN named.id IS NULL THEN present."gstCode" ELSE named."gstCode" END AS "unitCode"
  FROM (${salesLines(co, f)}) t
  JOIN "Item" i ON i.id = t."itemId" AND i."companyId" = ${co}
  LEFT JOIN "Unit" present ON present.id = i."unitId" AND present."companyId" = ${co}
  LEFT JOIN LATERAL (
    SELECT u.id, u."gstCode" FROM "Unit" u WHERE u."companyId" = ${co} AND lower(u.name) = lower(t."unitName") ORDER BY u.id LIMIT 1
  ) named ON true`;

const sums = Prisma.sql`SUM(taxable) AS taxable, SUM(cgst) AS cgst, SUM(sgst) AS sgst, SUM(igst) AS igst, SUM(taxable + cgst + sgst + igst) AS total`;

export type Sums = { taxable: unknown; cgst: unknown; sgst: unknown; igst: unknown; total: unknown };

/** B2B and large B2C documents, listed singly, one row per tax rate. */
export const gstInvoiceRows = (client: Db, co: string, f: Range) =>
  client.$queryRaw<(Sums & {
    class: "B2B" | "B2CL"; doc: "INVOICE" | "SALE_CREDIT" | "SALE_DEBIT"; docId: string; number: string; date: Date; originalNumber: string | null;
    docTotal: unknown; buyerName: string; gstin: string | null; state: string | null; rate: unknown;
  })[]>`
    SELECT class, doc, "docId", number, date, "originalNumber", "docTotal", "buyerName", gstin, state, "taxRate" AS rate, ${sums}
    FROM (${salesLines(co, f)}) t WHERE class IN ('B2B', 'B2CL')
    GROUP BY class, doc, "docId", number, date, "originalNumber", "docTotal", "buyerName", gstin, state, "taxRate"
    ORDER BY class, date, number, "taxRate"`;

/** Small B2C by state and rate, notes netted (a row can be negative). */
export const gstB2cRows = (client: Db, co: string, f: Range) =>
  client.$queryRaw<(Sums & { state: string | null; supplyType: "INTRA" | "INTER"; rate: unknown })[]>`
    SELECT state, "supplyType", "taxRate" AS rate, ${sums}
    FROM (${salesLines(co, f)}) t WHERE class = 'B2CS' GROUP BY state, "supplyType", "taxRate" ORDER BY state, "supplyType", "taxRate"`;

/** Totals of each part: B2B, large B2C, small B2C and bill of supply. */
export const gstSplitRows = (client: Db, co: string, f: Range) =>
  client.$queryRaw<(Sums & { class: "B2B" | "B2CL" | "B2CS" | "BOS" })[]>`
    SELECT class, ${sums} FROM (${salesLines(co, f)}) t GROUP BY class`;

/** HSN summary by part, HSN, unit code and rate. Lines with no HSN are counted, on their own rows. */
export const gstHsnRows = (client: Db, co: string, f: Range, digits: number) =>
  client.$queryRaw<(Sums & { section: "B2B" | "B2C" | "BOS"; hsn: string | null; fromItem: boolean; unitCode: string | null; rate: unknown; quantity: unknown })[]>`
    SELECT CASE WHEN class IN ('B2CL', 'B2CS') THEN 'B2C' ELSE class END AS section, code AS hsn, bool_or("fromItem") AS "fromItem",
      "unitCode", "taxRate" AS rate, SUM(quantity) AS quantity, ${sums}
    FROM (${coded(co, f, digits)}) t GROUP BY 1, code, "unitCode", "taxRate" ORDER BY 1, code NULLS FIRST, "unitCode", "taxRate"`;

/** What to correct before filing: items with no usable HSN or unit code, by document. */
export const gstFixRows = (client: Db, co: string, f: Range, digits: number) =>
  client.$queryRaw<{ doc: "INVOICE" | "SALE_CREDIT" | "SALE_DEBIT"; docId: string; number: string; itemId: string; itemName: string; noHsn: boolean; noUnit: boolean }[]>`
    SELECT doc, "docId", number, "itemId", "itemName", bool_or(code IS NULL) AS "noHsn", bool_or("unitCode" IS NULL) AS "noUnit"
    FROM (${coded(co, f, digits)}) t WHERE code IS NULL OR "unitCode" IS NULL
    GROUP BY doc, "docId", number, "itemId", "itemName" ORDER BY number, "itemName"`;

/**
 * Documents issued, by series (the number before the last "/"), cancelled ones included.
 * `otherMonths`: numbers between the first and last that are dated in another month.
 */
export const gstDocumentRows = (client: Db, co: string, f: Range) =>
  client.$queryRaw<{ type: "INVOICE" | "SALE_CREDIT" | "SALE_DEBIT"; series: string; first: string; last: string; total: number; cancelled: number; otherMonths: number }[]>`
    WITH d AS (
      SELECT type, number, date, cancelled, regexp_replace(number, '/[^/]*$', '') AS series,
        NULLIF(regexp_replace(regexp_replace(number, '^.*/', ''), '[^0-9]', '', 'g'), '')::bigint AS seq
      FROM (
        SELECT 'INVOICE' AS type, number, "invoiceDate" AS date, status = 'CANCELLED' AS cancelled FROM "Sale" WHERE "companyId" = ${co} AND number IS NOT NULL
        UNION ALL
        SELECT kind::text, number, date, status = 'CANCELLED' FROM "Note" WHERE "companyId" = ${co} AND kind IN ('SALE_CREDIT', 'SALE_DEBIT')
      ) a
    ), m AS (
      SELECT type, series, min(seq) AS a, max(seq) AS b, count(*)::int AS total, count(*) FILTER (WHERE cancelled)::int AS cancelled,
        (array_agg(number ORDER BY seq))[1] AS first, (array_agg(number ORDER BY seq DESC))[1] AS last
      FROM d WHERE date BETWEEN ${f.from}::date AND ${f.to}::date GROUP BY type, series
    )
    SELECT m.type, m.series, m.first, m.last, m.total, m.cancelled,
      (SELECT count(*)::int FROM d WHERE d.type = m.type AND d.series = m.series AND d.seq BETWEEN m.a AND m.b) - m.total AS "otherMonths"
    FROM m ORDER BY m.type, m.series`;
