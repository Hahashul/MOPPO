import { Prisma, type Role } from "@prisma/client";
import type { z } from "zod";
import type { db } from "@/backend/database/db";
import { isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { containsText, escapeLike } from "@/backend/lib/filters";
import { runService } from "@/backend/lib/service-run";
import { onAccountOf, openByAge } from "@/backend/modules/payments/due";
import { todayIst } from "@/backend/modules/payments/schema";
import { GST_STATES } from "@/backend/lib/gstin";
import { profitOf, profitRows, type ProfitRow } from "./profit";
import { gstB2cRows, gstDocumentRows, gstFixRows, gstHsnRows, gstInvoiceRows, gstSplitRows, salesLines, type Sums } from "./gst";
import { lookupInput } from "@/backend/modules/sales/schema";
import {
  counted,
  ageingInput, BASIC_REPORTS, BASIS, BUCKETS, EXPORT_BATCH, exportInput, GST_NOTE, invalidFrom, istEnd, istStart,
  lowStockInput, MAX_EXPORT_ROWS, monthsOf, movementInput, productionInput, rangeInput, rangeOf, REPORT_IDS, REPORT_PAGE_SIZE, type ReportItemOption,
  refuse, registerInput, ReportRefusal, gstMonthInput,
  type GstB2cRow, type GstDoc, type GstDocumentRow, type GstHsnRow, type GstInvoiceRow, type GstPart, type GstReturn, statementInput, valuationInput,
  type AgeingChart, type AgeingRow, type AgeingTotals, type ByMonth, type MovementChart, type ProductionChart, type PurchaseChart, type SalesChart, type TopContact, type ValuationChart, type ExportFile, type GstMonth, type GstSummary, type GstTotals, type LowStockRow, type MovementRow,
  type Page, type ProductionRow, type ProfitReport, type PurchaseRow, type PurchaseTotals, type Range, type ReportError, type ReportId, type ReportResult,
  type SalesRow, type SalesTotals, type StatementRow, type StatementTotals, type ValuationRow,
} from "./schema";

// Reports (T11). They only read: every figure is added up in SQL from the stored
// documents, so a total always equals its rows. Each report is one definition
// (filters, rows, totals, CSV columns) used by its screen function and the export.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type DecimalValue = Prisma.Decimal | string | number;
type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, ReportError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const ZERO = new Decimal(0);
const dec = (v: unknown) => new Decimal(v as DecimalValue);
const m2 = (v: unknown) => dec(v ?? 0).toFixed(2);
const q3 = (v: unknown) => dec(v ?? 0).toFixed(3);
const day = (d: Date) => d.toISOString().slice(0, 10);
const sumOf = (xs: Decimal[]) => xs.reduce((a, b) => a.plus(b), ZERO);
const like = (q: string) => `%${escapeLike(q)}%`;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const p = schema.safeParse(input ?? {});
  if (!p.success) throw new ReportRefusal(invalidFrom(p.error.issues));
  return p.data;
}

// ---------- The shape of a report ----------

type Def<F, R, T, C = void> = {
  access: "report.basic" | "report.full";
  parse: (input: unknown) => F;
  resolve?: (client: Db, co: string, f: F) => Promise<F>; // checks that need the database (a contact)
  rows: (client: Db, co: string, f: F, skip: number, take: number, after?: R) => Promise<R[]>; // `after`: the last row read, for registers that export by keyset
  keyset?: boolean;
  count: (client: Db, co: string, f: F) => Promise<number>;
  totals: (client: Db, co: string, f: F) => Promise<T>;
  chart?: (client: Db, co: string, f: F) => Promise<C>; // on screen only; the export never runs it
  basis: (f: F) => string;
  headers: string[];
  cells: (r: R) => string[];
  totalCells: (t: T) => string[];
  file: (f: F, today: string) => string;
  tail?: string[]; // a closing line of the CSV
};

/** Runs `fn` once per filter object, so rows and totals that come from one query don't ask twice. */
const once = <F extends object, V>(fn: (client: Db, co: string, f: F) => Promise<V>) => {
  const seen = new WeakMap<F, Promise<V>>();
  return (client: Db, co: string, f: F) => {
    let hit = seen.get(f);
    if (!hit) seen.set(f, (hit = fn(client, co, f)));
    return hit;
  };
};

const withRange = <S extends z.ZodType<{ from?: string; to?: string }>>(schema: S) => (input: unknown) => {
  const f = parse(schema, input);
  return { ...f, ...rangeOf(f) };
};

/** The screen function of a paged report. */
type ChartOf<C> = [C] extends [void] ? unknown : { chart: C };
function screen<F extends { page: number }, R, T, C = void, X extends object = object>(d: Def<F, R, T, C>, extra?: (f: F) => X) {
  return (ctx: Ctx, input: unknown): Promise<ReportResult<Page<R, T> & X & ChartOf<C>>> =>
    run(ctx, d.access, async (ctx, client) => {
      const co = ctx.companyId;
      const parsed = d.parse(input);
      const f = d.resolve ? await d.resolve(client, co, parsed) : parsed;
      const [rows, total, totals, chart] = await Promise.all([
        d.rows(client, co, f, (f.page - 1) * REPORT_PAGE_SIZE, REPORT_PAGE_SIZE), d.count(client, co, f), d.totals(client, co, f), d.chart?.(client, co, f),
      ]);
      return {
        rows, totals, page: f.page, pageCount: Math.max(1, Math.ceil(total / REPORT_PAGE_SIZE)), total, basis: d.basis(f), ...(extra?.(f) ?? ({} as X)),
        ...(d.chart ? { chart } : {}),
      } as Page<R, T> & X & ChartOf<C>;
    });
}

// ---------- R1 and R2: registers ----------

type RegisterFilter = Range & { contactId?: string; includeCancelled: boolean; page: number };

/** Sales and purchases have the same register shape; only the table and column names differ (constants, never input). */
function registerSql(kind: "sale" | "purchase") {
  const sale = kind === "sale";
  const t = Prisma.raw(sale ? `"Sale"` : `"Purchase"`);
  const date = Prisma.raw(sale ? `s."invoiceDate"` : `s."billDate"`);
  const who = Prisma.raw(sale ? `s."contactId"` : `s."supplierId"`);
  const open = sale ? "ISSUED" : "RECEIVED";
  const where = (co: string, f: RegisterFilter) => Prisma.sql`
    s."companyId" = ${co} AND s.status::text = ANY(${f.includeCancelled ? [open, "CANCELLED"] : [open]})
    AND ${date} BETWEEN ${f.from}::date AND ${f.to}::date ${f.contactId ? Prisma.sql`AND ${who} = ${f.contactId}` : Prisma.empty}`;
  const sums = (extra: Prisma.Sql) => Prisma.sql`
    count(*) FILTER (WHERE s.status::text = ${open})::int AS count,
    COALESCE(SUM(s.subtotal) FILTER (WHERE s.status::text = ${open}), 0) AS taxable,
    COALESCE(SUM(s.cgst) FILTER (WHERE s.status::text = ${open}), 0) AS cgst,
    COALESCE(SUM(s.sgst) FILTER (WHERE s.status::text = ${open}), 0) AS sgst,
    COALESCE(SUM(s.igst) FILTER (WHERE s.status::text = ${open}), 0) AS igst,
    COALESCE(SUM(s.total) FILTER (WHERE s.status::text = ${open}), 0) AS total ${extra}`;
  const count = async (client: Db, co: string, f: RegisterFilter) =>
    (await client.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM ${t} s WHERE ${where(co, f)}`)[0].n;
  /** Counted documents by month, the 5 biggest contacts, and how many contacts there are (whole filtered set). */
  const chart = async (client: Db, co: string, f: RegisterFilter) => {
    const w = where(co, { ...f, includeCancelled: false });
    const [months, top, [who_]] = await Promise.all([
      client.$queryRaw<{ m: string; total: unknown; n: number }[]>`
        SELECT to_char(${date}, 'YYYY-MM') AS m, COALESCE(SUM(s.total), 0) AS total, count(*)::int AS n FROM ${t} s WHERE ${w} GROUP BY 1`,
      client.$queryRaw<{ id: string; name: string; total: unknown }[]>`
        SELECT c.id, c.name, SUM(s.total) AS total FROM ${t} s JOIN "Contact" c ON c.id = ${who} AND c."companyId" = ${co}
        WHERE ${w} GROUP BY c.id, c.name ORDER BY total DESC, c.name, c.id LIMIT 5`,
      client.$queryRaw<{ n: number }[]>`SELECT count(DISTINCT ${who})::int AS n FROM ${t} s WHERE ${w}`,
    ]);
    const by = new Map(months.map((x) => [x.m, x]));
    const byMonth: ByMonth = monthsOf(f).map((month) => ({ month, total: m2(by.get(month)?.total), count: by.get(month)?.n ?? 0 }));
    const page = sale ? "sales-register" : "purchase-register";
    const top5: TopContact[] = top.map((x) => ({
      contactId: x.id, name: x.name, total: m2(x.total), href: `/reports/${page}?contactId=${x.id}&from=${f.from}&to=${f.to}`,
    }));
    return { byMonth, top5, n: who_.n };
  };
  return { t, date, open, where, sums, count, chart };
}

type Money = { taxable: unknown; cgst: unknown; sgst: unknown; igst: unknown; total: unknown };
const money = (r: Money, cancelled: boolean) =>
  cancelled
    ? { taxable: "0.00", cgst: "0.00", sgst: "0.00", igst: "0.00", total: "0.00" }
    : { taxable: m2(r.taxable), cgst: m2(r.cgst), sgst: m2(r.sgst), igst: m2(r.igst), total: m2(r.total) };
const STATUS_WORD = { ISSUED: "Issued", RECEIVED: "Received", CANCELLED: "Cancelled" } as const;
const SUPPLY_WORD = { INTRA: "Same state", INTER: "Other state", NONE: "Bill of supply" } as const;

const S = registerSql("sale");
const salesDef: Def<RegisterFilter, SalesRow, SalesTotals, SalesChart> = {
  access: "report.basic",
  parse: withRange(registerInput),
  keyset: true,
  rows: async (client, co, f, skip, take, after) => {
    const rows = await client.$queryRaw<(Money & {
      id: string; date: Date; number: string; contactId: string; buyerName: string; buyerGstin: string | null; supplyType: SalesRow["supplyType"]; status: SalesRow["status"];
    })[]>`
      SELECT s.id, s."invoiceDate" AS date, s.number, s."contactId", s."buyerName", s."buyerGstin", s."supplyType"::text AS "supplyType",
        s.subtotal AS taxable, s.cgst, s.sgst, s.igst, s.total, s.status::text AS status
      FROM "Sale" s WHERE ${S.where(co, f)}
      ${after ? Prisma.sql`AND (s."invoiceDate", s.number, s.id) < (${after.date}::date, ${after.number}, ${after.saleId})` : Prisma.empty}
      ORDER BY s."invoiceDate" DESC, s.number DESC, s.id DESC LIMIT ${take} OFFSET ${skip}`;
    return rows.map((r) => ({
      saleId: r.id, date: day(r.date), number: r.number, contactId: r.contactId, buyerName: r.buyerName, buyerGstin: r.buyerGstin, supplyType: r.supplyType,
      ...money(r, r.status === "CANCELLED"), status: r.status, href: `/sales/${r.id}`,
    }));
  },
  count: S.count,
  totals: async (client, co, f) => {
    const [r] = await client.$queryRaw<(Money & { count: number })[]>`SELECT ${S.sums(Prisma.empty)} FROM "Sale" s WHERE ${S.where(co, f)}`;
    return { count: r.count, ...money(r, false) };
  },
  chart: async (client, co, f) => {
    const c = await S.chart(client, co, f);
    return { byMonth: c.byMonth, topCustomers: c.top5, customerCount: c.n };
  },
  basis: (f) => BASIS.sales(f),
  headers: ["Date", "Invoice", "Buyer", "Buyer GSTIN", "Supply", "Taxable value", "CGST", "SGST", "IGST", "Total", "Status"],
  cells: (r) => [r.date, r.number, r.buyerName, r.buyerGstin ?? "", SUPPLY_WORD[r.supplyType], r.taxable, r.cgst, r.sgst, r.igst, r.total, STATUS_WORD[r.status]],
  totalCells: (t) => ["Total", counted(t.count, "invoice"), "", "", "", t.taxable, t.cgst, t.sgst, t.igst, t.total, ""],
  file: (f) => `sales-register_${f.from}_${f.to}.csv`,
};

const P = registerSql("purchase");
const purchaseDef: Def<RegisterFilter, PurchaseRow, PurchaseTotals, PurchaseChart> = {
  access: "report.full",
  parse: withRange(registerInput),
  keyset: true,
  rows: async (client, co, f, skip, take, after) => {
    const rows = await client.$queryRaw<(Money & {
      id: string; date: Date; number: string; billNo: string; supplierId: string; supplierName: string; supplierGstin: string | null; supplyType: PurchaseRow["supplyType"];
      roundOff: unknown; status: PurchaseRow["status"];
    })[]>`
      SELECT s.id, s."billDate" AS date, s.number, s."billNo", s."supplierId", s."supplierName", s."supplierGstin", s."supplyType"::text AS "supplyType",
        s.subtotal AS taxable, s.cgst, s.sgst, s.igst, s."roundOff", s.total, s.status::text AS status
      FROM "Purchase" s WHERE ${P.where(co, f)}
      ${after ? Prisma.sql`AND (s."billDate", s.number, s.id) < (${after.date}::date, ${after.number}, ${after.purchaseId})` : Prisma.empty}
      ORDER BY s."billDate" DESC, s.number DESC, s.id DESC LIMIT ${take} OFFSET ${skip}`;
    return rows.map((r) => ({
      purchaseId: r.id, date: day(r.date), number: r.number, billNo: r.billNo, supplierId: r.supplierId, supplierName: r.supplierName, supplierGstin: r.supplierGstin,
      supplyType: r.supplyType, ...money(r, r.status === "CANCELLED"), roundOff: r.status === "CANCELLED" ? "0.00" : m2(r.roundOff), status: r.status,
      href: `/purchases/${r.id}`,
    }));
  },
  count: P.count,
  totals: async (client, co, f) => {
    const [r] = await client.$queryRaw<(Money & { count: number; roundOff: unknown })[]>`
      SELECT ${P.sums(Prisma.sql`, COALESCE(SUM(s."roundOff") FILTER (WHERE s.status::text = ${P.open}), 0) AS "roundOff"`)}
      FROM "Purchase" s WHERE ${P.where(co, f)}`;
    return { count: r.count, ...money(r, false), roundOff: m2(r.roundOff) };
  },
  chart: async (client, co, f) => {
    const c = await P.chart(client, co, f);
    return { byMonth: c.byMonth, topSuppliers: c.top5, supplierCount: c.n };
  },
  basis: (f) => BASIS.purchases(f),
  headers: ["Date", "Our number", "Supplier bill no", "Supplier", "Supplier GSTIN", "Supply", "Taxable value", "CGST", "SGST", "IGST", "Round off", "Total", "Status"],
  cells: (r) => [r.date, r.number, r.billNo, r.supplierName, r.supplierGstin ?? "", SUPPLY_WORD[r.supplyType], r.taxable, r.cgst, r.sgst, r.igst, r.roundOff, r.total, STATUS_WORD[r.status]],
  totalCells: (t) => ["Total", counted(t.count, "bill"), "", "", "", "", t.taxable, t.cgst, t.sgst, t.igst, t.roundOff, t.total, ""],
  file: (f) => `purchase-register_${f.from}_${f.to}.csv`,
};

// ---------- R3: GST summary by month ----------

type Parts = { m: string } & Record<string, unknown>;

const gstMonths = once(async (client: Db, co: string, f: Range): Promise<GstMonth[]> => {
  const between = Prisma.sql`BETWEEN ${f.from}::date AND ${f.to}::date`;
  // A supplier return counts in the month of the supplier's credit note (D11), and takes away from purchases.
  const returned = Prisma.sql`n."companyId" = ${co} AND n.kind = 'PURCHASE_RETURN' AND n.status = 'ACTIVE' AND n."gstMonth" BETWEEN ${f.from.slice(0, 7)} AND ${f.to.slice(0, 7)}`;
  const [sales, bills, claim] = await Promise.all([
    client.$queryRaw<Parts[]>`
      SELECT to_char(date, 'YYYY-MM') AS m,
        COALESCE(SUM(taxable) FILTER (WHERE "supplyType" <> 'NONE'), 0) AS "outTaxable",
        COALESCE(SUM(taxable) FILTER (WHERE "supplyType" = 'NONE'), 0) AS bos,
        SUM(cgst) AS cgst, SUM(sgst) AS sgst, SUM(igst) AS igst
      FROM (${salesLines(co, f)}) x GROUP BY 1`,
    client.$queryRaw<Parts[]>`
      SELECT m, SUM(taxable) AS taxable, SUM(cgst) AS cgst, SUM(sgst) AS sgst, SUM(igst) AS igst, SUM("roundOff") AS "roundOff" FROM (
        SELECT to_char("billDate", 'YYYY-MM') AS m, subtotal AS taxable, cgst, sgst, igst, "roundOff"
        FROM "Purchase" WHERE "companyId" = ${co} AND status = 'RECEIVED' AND "billDate" ${between}
        UNION ALL
        SELECT n."gstMonth", -n.subtotal, -n.cgst, -n.sgst, -n.igst, -n."roundOff" FROM "Note" n WHERE ${returned}
      ) x GROUP BY 1`,
    // Claimable tax is the line tax of a regular-registered buyer's lines not marked as non-claimable.
    client.$queryRaw<Parts[]>`
      SELECT m, SUM(cgst) AS cgst, SUM(sgst) AS sgst, SUM(igst) AS igst FROM (
        SELECT to_char(p."billDate", 'YYYY-MM') AS m, l.cgst, l.sgst, l.igst
        FROM "PurchaseLine" l JOIN "Purchase" p ON p.id = l."purchaseId" AND p."companyId" = ${co}
        WHERE l."companyId" = ${co} AND p.status = 'RECEIVED' AND p."companyGstRegistration" = 'REGULAR' AND NOT l."gstNotClaimable"
          AND p."billDate" ${between}
        UNION ALL
        SELECT n."gstMonth", -x.cgst, -x.sgst, -x.igst
        FROM "Note" n JOIN "NoteLine" x ON x."noteId" = n.id AND x."companyId" = ${co}
        JOIN "PurchaseLine" l ON l."purchaseId" = n."purchaseId" AND l."lineNo" = x."originalLineNo" AND l."companyId" = ${co}
        WHERE ${returned} AND n."companyGstRegistration" = 'REGULAR' AND NOT l."gstNotClaimable"
      ) y GROUP BY 1`,
  ]);
  const by = (xs: Parts[]) => new Map(xs.map((x) => [x.m, x]));
  const [s, b, c] = [by(sales), by(bills), by(claim)];
  return monthsOf(f).map((month) => {
    const [so, bo, cl] = [s.get(month), b.get(month), c.get(month)];
    const v = (row: Parts | undefined, key: string) => dec(row?.[key] ?? 0);
    const inC = v(cl, "cgst"), inS = v(cl, "sgst"), inI = v(cl, "igst");
    const out = v(so, "cgst").plus(v(so, "sgst")).plus(v(so, "igst"));
    return {
      month, outTaxable: m2(v(so, "outTaxable")), billOfSupplyValue: m2(v(so, "bos")), outCgst: m2(v(so, "cgst")), outSgst: m2(v(so, "sgst")), outIgst: m2(v(so, "igst")),
      inTaxable: m2(v(bo, "taxable")), inCgst: m2(inC), inSgst: m2(inS), inIgst: m2(inI),
      ncCgst: m2(v(bo, "cgst").minus(inC)), ncSgst: m2(v(bo, "sgst").minus(inS)), ncIgst: m2(v(bo, "igst").minus(inI)),
      inRoundOff: m2(v(bo, "roundOff")), netPayable: m2(out.minus(inC).minus(inS).minus(inI)), outTax: m2(out), inTaxClaimable: m2(inC.plus(inS).plus(inI)),
    };
  });
});

const GST_KEYS = [
  "outTaxable", "billOfSupplyValue", "outCgst", "outSgst", "outIgst", "inTaxable", "inCgst", "inSgst", "inIgst",
  "ncCgst", "ncSgst", "ncIgst", "inRoundOff", "netPayable",
] as const;

const gstDef: Def<Range, GstMonth, GstTotals> = {
  access: "report.full",
  parse: withRange(rangeInput),
  rows: (client, co, f) => gstMonths(client, co, f),
  count: async (client, co, f) => (await gstMonths(client, co, f)).length,
  totals: async (client, co, f) => {
    const rows = await gstMonths(client, co, f);
    return Object.fromEntries(([...GST_KEYS, "outTax", "inTaxClaimable"] as const).map((k) => [k, m2(sumOf(rows.map((r) => dec(r[k]))))])) as GstTotals;
  },
  basis: (f) => BASIS.gst(f),
  headers: ["Month", "Taxable sales", "Bill of supply", "Output CGST", "Output SGST", "Output IGST", "Taxable purchases", "Input CGST", "Input SGST", "Input IGST",
    "Not claimable CGST", "Not claimable SGST", "Not claimable IGST", "Purchase round off", "Net tax payable"],
  cells: (r) => [r.month, ...GST_KEYS.map((k) => r[k])],
  totalCells: (t) => ["Total", ...GST_KEYS.map((k) => t[k])],
  file: (f) => `gst-summary_${f.from}_${f.to}.csv`,
  tail: [GST_NOTE],
};

// ---------- "For your accountant": the parts of one month (batch 6) ----------

type GstFilter = { month: string } & Range;

const parseMonth = (input: unknown): GstFilter => {
  const today = todayIst();
  const before = new Date(`${today.slice(0, 7)}-01T00:00:00.000Z`);
  before.setUTCDate(0);
  const month = parse(gstMonthInput, input).month ?? day(before).slice(0, 7);
  const end = new Date(`${month}-01T00:00:00.000Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { month, from: `${month}-01`, to: day(end) };
};

const gstMoney = (r?: Partial<Sums>) => ({ taxable: m2(r?.taxable), cgst: m2(r?.cgst), sgst: m2(r?.sgst), igst: m2(r?.igst), total: m2(r?.total) });
const stateName = (code: string | null) => (code ? (GST_STATES as Record<string, string>)[code] ?? null : null);
const docHref = (doc: GstDoc, id: string) => (doc === "INVOICE" ? `/sales/${id}` : `/notes/${id}`);
const hsnDigits = once(async (client: Db, co: string): Promise<4 | 6> => {
  const c = await client.company.findUnique({ where: { id: co }, select: { settings: true } });
  return (c?.settings as Record<string, unknown> | null)?.turnoverAbove5Cr === true ? 6 : 4;
});

// shortcut: a month is read whole, without pages; page these when one month passes a few thousand documents.
const gstInvoices = once(async (client: Db, co: string, f: GstFilter): Promise<GstInvoiceRow[]> =>
  (await gstInvoiceRows(client, co, f)).map((r) => ({
    class: r.class, doc: r.doc, number: r.number, date: day(r.date), originalNumber: r.originalNumber,
    documentTotal: m2(r.docTotal), buyerName: r.buyerName, gstin: r.gstin || null, stateCode: r.state, stateName: stateName(r.state),
    rate: m2(r.rate), ...gstMoney(r), href: docHref(r.doc, r.docId),
  })));
const gstB2c = once(async (client: Db, co: string, f: GstFilter): Promise<GstB2cRow[]> =>
  (await gstB2cRows(client, co, f)).map((r) => ({ stateCode: r.state, stateName: stateName(r.state), supplyType: r.supplyType, rate: m2(r.rate), ...gstMoney(r) })));
const gstHsn = once(async (client: Db, co: string, f: GstFilter): Promise<GstHsnRow[]> =>
  (await gstHsnRows(client, co, f, await hsnDigits(client, co, f))).map((r) => ({
    section: r.section, hsn: r.hsn, fromItem: r.fromItem, unitCode: r.unitCode, rate: m2(r.rate), quantity: q3(r.quantity), ...gstMoney(r),
  })));
const gstDocuments = once(async (client: Db, co: string, f: GstFilter): Promise<GstDocumentRow[]> =>
  (await gstDocumentRows(client, co, f)).map((r) => ({ ...r, net: r.total - r.cancelled })));

const GST_DOC_WORD: Record<GstDoc, string> = { INVOICE: "Invoice", SALE_CREDIT: "Credit note", SALE_DEBIT: "Debit note" };
const MONEY_HEADERS = ["Taxable value", "CGST", "SGST", "IGST", "Total"];
const moneyCells = (r: ReturnType<typeof gstMoney>) => [r.taxable, r.cgst, r.sgst, r.igst, r.total];

function gstPart<R>(
  part: GstPart, rows: (client: Db, co: string, f: GstFilter) => Promise<R[]>, headers: string[],
  cells: (r: R) => string[], totalCells: (all: R[]) => string[]
): Def<GstFilter, R, R[]> {
  return {
    access: "report.full", parse: parseMonth, rows,
    count: async (client, co, f) => (await rows(client, co, f)).length,
    totals: rows,
    basis: (f) => BASIS.gstReturn(f),
    headers, cells, totalCells,
    file: (f) => `${part}_${f.month}.csv`,
    tail: [GST_NOTE],
  };
}
const moneyTotal = <R extends ReturnType<typeof gstMoney>>(all: R[]) =>
  (["taxable", "cgst", "sgst", "igst", "total"] as const).map((k) => m2(sumOf(all.map((r) => dec(r[k])))));

const gstPartDefs = {
  "gst-invoices": gstPart("gst-invoices", gstInvoices,
    ["Class", "Document", "Number", "Date", "Against invoice", "Buyer", "GSTIN", "State", "Document value", "Rate %", ...MONEY_HEADERS],
    (r) => [r.class === "B2B" ? "B2B" : "B2C large", GST_DOC_WORD[r.doc], r.number, r.date, r.originalNumber ?? "", r.buyerName, r.gstin ?? "", r.stateName ?? "", r.documentTotal, r.rate, ...moneyCells(r)],
    (all) => ["Total", "", "", "", "", "", "", "", "", "", ...moneyTotal(all)]),
  "gst-b2c": gstPart("gst-b2c", gstB2c, ["State", "Supply", "Rate %", ...MONEY_HEADERS],
    (r) => [r.stateName ?? "", r.supplyType === "INTER" ? "Inter-state" : "Within the state", r.rate, ...moneyCells(r)],
    (all) => ["Total", "", "", ...moneyTotal(all)]),
  "gst-hsn": gstPart("gst-hsn", gstHsn, ["Part", "HSN", "From the item", "Unit code", "Rate %", "Quantity", ...MONEY_HEADERS],
    (r) => [r.section === "BOS" ? "Bill of supply" : r.section, r.hsn ?? "No HSN", r.fromItem ? "Yes" : "", r.unitCode ?? "", r.rate, r.quantity, ...moneyCells(r)],
    (all) => ["Total", "", "", "", "", "", ...moneyTotal(all)]),
  "gst-documents": gstPart("gst-documents", gstDocuments, ["Document", "Series", "First", "Last", "Total", "Cancelled", "Net", "Numbers from other months"],
    (r) => [GST_DOC_WORD[r.type], r.series, r.first, r.last, String(r.total), String(r.cancelled), String(r.net), String(r.otherMonths)],
    (all) => ["Total", "", "", "", ...(["total", "cancelled", "net"] as const).map((k) => String(all.reduce((n, r) => n + r[k], 0))), ""]),
};

/** Everything on the "For your accountant" page, for one month. */
export function gstReturn(ctx: Ctx, input: unknown): Promise<ReportResult<GstReturn>> {
  return run(ctx, "report.full", async (ctx, client) => {
    const co = ctx.companyId;
    const f = parseMonth(input);
    const digits = await hsnDigits(client, co, f);
    const [split, invoices, b2c, hsn, documents, fixes, returnsWaiting] = await Promise.all([
      gstSplitRows(client, co, f), gstInvoices(client, co, f), gstB2c(client, co, f), gstHsn(client, co, f), gstDocuments(client, co, f),
      gstFixRows(client, co, f, digits),
      client.note.count({ where: { kind: "PURCHASE_RETURN", status: "ACTIVE", gstMonth: null, date: { lte: new Date(f.to) } } }),
    ]);
    const part = (c: string) => gstMoney(split.find((r) => r.class === c));
    const all = (k: keyof Sums) => sumOf(split.map((r) => dec(r[k])));
    return {
      month: f.month, open: f.month >= todayIst().slice(0, 7), digits, basis: BASIS.gstReturn(f), note: GST_NOTE,
      split: {
        b2b: part("B2B"), b2cLarge: part("B2CL"), b2cSmall: part("B2CS"), billOfSupply: part("BOS"),
        total: gstMoney({ taxable: all("taxable"), cgst: all("cgst"), sgst: all("sgst"), igst: all("igst"), total: all("total") }),
      },
      invoices, b2c, hsn, documents,
      needsFixing: fixes.map((x) => ({ number: x.number, href: docHref(x.doc, x.docId), itemName: x.itemName, itemHref: `/items/${x.itemId}`, noHsn: x.noHsn, noUnit: x.noUnit })),
      returnsWaiting,
    };
  });
}

// ---------- R4 and R5: ageing ----------

type AgeingFilter = { contactId?: string; page: number };
const ageingAll = (side: "RECEIVED" | "PAID") =>
  once(async (client: Db, co: string, f: AgeingFilter): Promise<AgeingRow[]> => {
    const [aged, onAccount] = await Promise.all([openByAge(client, co, side, todayIst(), f.contactId), onAccountOf(client, co, side, f.contactId)]);
    const by = new Map(aged.map((a) => [a.contactId, a]));
    for (const [id, a] of onAccount) if (a.total.gt(ZERO) && !by.has(id)) by.set(id, { contactId: id, b0_30: ZERO, b31_60: ZERO, b61_90: ZERO, b90plus: ZERO });
    const names = new Map((await client.contact.findMany({ where: { id: { in: [...by.keys()] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    const label = side === "RECEIVED" ? "RECEIVABLE" : "PAYABLE";
    return [...by.values()]
      .map((b) => {
        const open = sumOf(BUCKETS.map((k) => b[k]));
        const held = onAccount.get(b.contactId)?.total ?? ZERO;
        const acc = held.gt(ZERO) ? held : ZERO;
        return {
          contactId: b.contactId, contactName: names.get(b.contactId) ?? "", b0_30: m2(b.b0_30), b31_60: m2(b.b31_60), b61_90: m2(b.b61_90), b90plus: m2(b.b90plus),
          open: m2(open), onAccount: m2(acc), net: m2(open.minus(acc)), statementHref: `/reports/statement/${b.contactId}?side=${label}`,
        };
      })
      .filter((r) => dec(r.open).gt(ZERO) || dec(r.onAccount).gt(ZERO))
      .sort((a, b) => dec(b.open).comparedTo(dec(a.open)) || a.contactName.localeCompare(b.contactName) || a.contactId.localeCompare(b.contactId));
  });

function ageingDef(side: "RECEIVED" | "PAID"): Def<AgeingFilter, AgeingRow, AgeingTotals, AgeingChart> {
  const all = ageingAll(side);
  return {
    access: "report.full",
    parse: (i) => parse(ageingInput, i),
    rows: async (client, co, f, skip, take) => (await all(client, co, f)).slice(skip, skip + take),
    count: async (client, co, f) => (await all(client, co, f)).length,
    totals: async (client, co, f) => {
      const rows = await all(client, co, f);
      const t = (k: keyof AgeingTotals) => m2(sumOf(rows.map((r) => dec(r[k]))));
      return { b0_30: t("b0_30"), b31_60: t("b31_60"), b61_90: t("b61_90"), b90plus: t("b90plus"), open: t("open"), onAccount: t("onAccount"), net: t("net") };
    },
    chart: async (client, co, f) => {
      const rows = await all(client, co, f);
      const t = (k: "b0_30" | "b31_60" | "b61_90" | "b90plus") => m2(sumOf(rows.map((r) => dec(r[k]))));
      return {
        buckets: { b0_30: t("b0_30"), b31_60: t("b31_60"), b61_90: t("b61_90"), b90plus: t("b90plus") },
        topContacts: rows.filter((r) => dec(r.open).gt(ZERO)).slice(0, 5).map((r) => ({ contactId: r.contactId, contactName: r.contactName, open: r.open, statementHref: r.statementHref })),
      };
    },
    basis: () => (side === "RECEIVED" ? BASIS.receivables : BASIS.payables)(todayIst()),
    headers: [side === "RECEIVED" ? "Customer" : "Supplier", "0 to 30 days", "31 to 60 days", "61 to 90 days", "Over 90 days", "Open", "On account", "Net"],
    cells: (r) => [r.contactName, r.b0_30, r.b31_60, r.b61_90, r.b90plus, r.open, r.onAccount, r.net],
    totalCells: (t) => ["Total", t.b0_30, t.b31_60, t.b61_90, t.b90plus, t.open, t.onAccount, t.net],
    file: (_f, today) => `${side === "RECEIVED" ? "receivables" : "payables"}_${today}.csv`,
  };
}

// ---------- R6: statement ----------

type Side = "RECEIVABLE" | "PAYABLE";
type StatementFilter = Range & { contactId: string; side?: Side; page: number; resolved?: { side: Side; name: string; phone: string | null } };

/** Every entry of one side up to `to`, as debit and credit columns. */
function entries(co: string, f: StatementFilter) {
  return f.resolved?.side === "RECEIVABLE"
    ? Prisma.sql`
        SELECT 'INVOICE' AS type, s.id, s."invoiceDate" AS date, s.number, NULL::text AS ref, s.total AS debit, 0::numeric AS credit, s."createdAt" AS at
        FROM "Sale" s WHERE s."companyId" = ${co} AND s."contactId" = ${f.contactId} AND s.status = 'ISSUED' AND s."invoiceDate" <= ${f.to}::date
        UNION ALL
        SELECT 'OLD_BILL', o.id, o."billDate", o."billNo", NULL::text, o.amount, 0::numeric, o."createdAt"
        FROM "OpeningDue" o WHERE o."companyId" = ${co} AND o."contactId" = ${f.contactId} AND o.direction = 'RECEIVED' AND o.status = 'ACTIVE' AND o."billDate" <= ${f.to}::date
        UNION ALL
        SELECT CASE WHEN p."isRefund" THEN 'REFUND' WHEN p."setOffId" IS NOT NULL THEN 'SET_OFF' ELSE 'RECEIPT' END, p.id, p."paidOn", p.number, p.reference,
          CASE WHEN p."isRefund" THEN p.amount ELSE 0 END, CASE WHEN p."isRefund" THEN 0 ELSE p.amount END, p."createdAt"
        FROM "Payment" p WHERE p."companyId" = ${co} AND p."contactId" = ${f.contactId} AND p.direction = (CASE WHEN p."isRefund" THEN 'PAID' ELSE 'RECEIVED' END)::"PaymentDirection" AND p.status = 'ACTIVE' AND p."paidOn" <= ${f.to}::date
        UNION ALL
        SELECT CASE WHEN n.kind = 'SALE_CREDIT' THEN 'CREDIT_NOTE' ELSE 'DEBIT_NOTE' END, n.id, n.date, n.number, NULL::text,
          CASE WHEN n.kind = 'SALE_DEBIT' THEN n.total ELSE 0 END, CASE WHEN n.kind = 'SALE_CREDIT' THEN n.total ELSE 0 END, n."createdAt"
        FROM "Note" n WHERE n."companyId" = ${co} AND n."contactId" = ${f.contactId} AND n.kind IN ('SALE_CREDIT', 'SALE_DEBIT') AND n.status = 'ACTIVE' AND n.date <= ${f.to}::date`
    : Prisma.sql`
        SELECT 'BILL' AS type, s.id, s."billDate" AS date, s.number, s."billNo" AS ref, 0::numeric AS debit, s.total AS credit, s."createdAt" AS at
        FROM "Purchase" s WHERE s."companyId" = ${co} AND s."supplierId" = ${f.contactId} AND s.status = 'RECEIVED' AND s."billDate" <= ${f.to}::date
        UNION ALL
        SELECT 'OLD_BILL', o.id, o."billDate", o."billNo", NULL::text, 0::numeric, o.amount, o."createdAt"
        FROM "OpeningDue" o WHERE o."companyId" = ${co} AND o."contactId" = ${f.contactId} AND o.direction = 'PAID' AND o.status = 'ACTIVE' AND o."billDate" <= ${f.to}::date
        UNION ALL
        SELECT CASE WHEN p."isRefund" THEN 'REFUND' WHEN p."setOffId" IS NOT NULL THEN 'SET_OFF' ELSE 'PAYMENT' END, p.id, p."paidOn", p.number, p.reference,
          CASE WHEN p."isRefund" THEN 0 ELSE p.amount END, CASE WHEN p."isRefund" THEN p.amount ELSE 0 END, p."createdAt"
        FROM "Payment" p WHERE p."companyId" = ${co} AND p."contactId" = ${f.contactId} AND p.direction = (CASE WHEN p."isRefund" THEN 'RECEIVED' ELSE 'PAID' END)::"PaymentDirection" AND p.status = 'ACTIVE' AND p."paidOn" <= ${f.to}::date
        UNION ALL
        SELECT 'SUPPLIER_RETURN', n.id, n.date, n.number, n."supplierNoteNo", n.total, 0::numeric, n."createdAt"
        FROM "Note" n WHERE n."companyId" = ${co} AND n."contactId" = ${f.contactId} AND n.kind = 'PURCHASE_RETURN' AND n.status = 'ACTIVE' AND n.date <= ${f.to}::date`;
}

/** What each entry adds to "amount owed on this side": receivable debit - credit, payable credit - debit. */
const owed = (f: StatementFilter) => (f.resolved?.side === "RECEIVABLE" ? Prisma.sql`(debit - credit)` : Prisma.sql`(credit - debit)`);

const statementTotals = once(async (client: Db, co: string, f: StatementFilter): Promise<StatementTotals & { n: number }> => {
  const [r] = await client.$queryRaw<{ opening: unknown; debit: unknown; credit: unknown; moved: unknown; n: number }[]>`
    WITH e AS (${entries(co, f)})
    SELECT COALESCE(SUM(${owed(f)}) FILTER (WHERE date < ${f.from}::date), 0) AS opening,
      COALESCE(SUM(debit) FILTER (WHERE date >= ${f.from}::date), 0) AS debit,
      COALESCE(SUM(credit) FILTER (WHERE date >= ${f.from}::date), 0) AS credit,
      COALESCE(SUM(${owed(f)}) FILTER (WHERE date >= ${f.from}::date), 0) AS moved,
      (count(*) FILTER (WHERE date >= ${f.from}::date))::int AS n FROM e`;
  return { opening: m2(r.opening), debit: m2(r.debit), credit: m2(r.credit), closing: m2(dec(r.opening).plus(dec(r.moved))), n: r.n };
});

const HREF = { INVOICE: "sales", BILL: "purchases", RECEIPT: "payments", PAYMENT: "payments", REFUND: "payments", SET_OFF: "payments", CREDIT_NOTE: "notes", DEBIT_NOTE: "notes", SUPPLIER_RETURN: "supplier-returns" } as const;
const TYPE_WORD = { OPENING: "Opening balance", OLD_BILL: "Old balance", INVOICE: "Invoice", BILL: "Bill", RECEIPT: "Receipt", PAYMENT: "Payment", REFUND: "Refund", SET_OFF: "Set off", CREDIT_NOTE: "Credit note", DEBIT_NOTE: "Debit note", SUPPLIER_RETURN: "Supplier return" } as const;

const statementDef: Def<StatementFilter, StatementRow, StatementTotals> = {
  access: "report.full",
  parse: withRange(statementInput) as (i: unknown) => StatementFilter,
  resolve: async (client, _co, f) => {
    const c = await client.contact.findFirst({ where: { id: f.contactId }, select: { name: true, type: true, phone: true } });
    if (!c) throw new ReportRefusal(refuse.contact());
    const side = f.side ?? (c.type === "CUSTOMER" ? "RECEIVABLE" : c.type === "SUPPLIER" ? "PAYABLE" : undefined);
    if (!side) throw new ReportRefusal(refuse.invalid("Choose receivable or payable.", "side"));
    if ((side === "RECEIVABLE" && c.type === "SUPPLIER") || (side === "PAYABLE" && c.type === "CUSTOMER")) {
      throw new ReportRefusal(refuse.invalid(`This contact is not a ${side === "RECEIVABLE" ? "customer" : "supplier"}.`, "side"));
    }
    return { ...f, side, resolved: { side, name: c.name, phone: c.phone } };
  },
  rows: async (client, co, f, skip, take) => {
    const totals = await statementTotals(client, co, f);
    const opening: StatementRow[] = skip === 0 ? [{ date: null, type: "OPENING", number: null, ref: null, debit: "0.00", credit: "0.00", balance: totals.opening, href: null }] : [];
    const offset = Math.max(0, skip - 1);
    const limit = skip === 0 ? take - 1 : take;
    const rows = await client.$queryRaw<{ type: keyof typeof HREF | "OLD_BILL"; id: string; date: Date; number: string; ref: string | null; debit: unknown; credit: unknown; balance: unknown }[]>`
      WITH e AS (${entries(co, f)}),
      r AS (SELECT e.*, SUM(${owed(f)}) OVER (ORDER BY date, at, id) AS balance FROM e)
      SELECT * FROM r WHERE date >= ${f.from}::date ORDER BY date, at, id LIMIT ${limit} OFFSET ${offset}`;
    return [
      ...opening,
      ...rows.map((r) => ({
        date: day(r.date), type: r.type, number: r.number, ref: r.ref, debit: m2(r.debit), credit: m2(r.credit), balance: m2(r.balance), href: r.type === "OLD_BILL" ? `/contacts/${f.contactId}` : `/${HREF[r.type]}/${r.id}`,
      })),
    ];
  },
  count: async (client, co, f) => (await statementTotals(client, co, f)).n + 1, // the opening row counts as a row
  totals: async (client, co, f) => {
    const t = await statementTotals(client, co, f);
    return { opening: t.opening, debit: t.debit, credit: t.credit, closing: t.closing };
  },
  basis: (f) => BASIS.statement(f, f.resolved?.side ?? "RECEIVABLE"),
  headers: ["Date", "Type", "Number", "Reference", "Debit", "Credit", "Balance"],
  cells: (r) => [r.date ?? "", TYPE_WORD[r.type], r.number ?? "", r.ref ?? "", r.debit, r.credit, r.balance],
  totalCells: (t) => ["Total", "", "", "", t.debit, t.credit, t.closing],
  file: (f) => `statement_${f.from}_${f.to}.csv`,
};

// ---------- R7 to R9: stock ----------

type StockFilter = { itemId?: string; kindId?: string; q?: string; page: number };

/** Items of stock-tracking types with their on hand (all stores added up; V1 has one). */
const stockFrom = (co: string) => Prisma.sql`
  FROM "Item" i
  JOIN "ItemKind" k ON k.id = i."kindId" AND k."companyId" = ${co} AND k."tracksStock"
  JOIN "Unit" u ON u.id = i."unitId" AND u."companyId" = ${co}
  LEFT JOIN (SELECT "itemId", SUM(quantity) AS q FROM "StockBalance" WHERE "companyId" = ${co} GROUP BY "itemId") b ON b."itemId" = i.id`;
const ON_HAND = Prisma.sql`COALESCE(b.q, 0)`;
const itemFilters = (f: { itemId?: string; kindId?: string; q?: string }) => [
  ...(f.itemId ? [Prisma.sql`i.id = ${f.itemId}`] : []),
  ...(f.kindId ? [Prisma.sql`i."kindId" = ${f.kindId}`] : []),
  ...(f.q ? [Prisma.sql`(i.name ILIKE ${like(f.q)} OR i.sku ILIKE ${like(f.q)})`] : []),
];
const whereAll = (co: string, more: Prisma.Sql[]) => Prisma.sql`WHERE ${Prisma.join([Prisma.sql`i."companyId" = ${co}`, ...more], " AND ")}`;

type ValuationFilter = StockFilter & { includeZero: boolean; status: "active" | "archived" | "all" };
const valuationWhere = (co: string, f: ValuationFilter) =>
  whereAll(co, [
    ...itemFilters(f),
    ...(f.status === "all" ? [] : [Prisma.sql`i."isActive" = ${f.status === "active"}`]),
    ...(f.includeZero ? [] : [Prisma.sql`${ON_HAND} <> 0`]),
  ]);
const VALUE = Prisma.sql`ROUND(${ON_HAND} * i."costPrice", 2)`;

const valuationDef: Def<ValuationFilter, ValuationRow, { count: number; value: string }, ValuationChart> = {
  access: "report.full",
  parse: (i) => parse(valuationInput, i),
  rows: async (client, co, f, skip, take) => {
    const rows = await client.$queryRaw<{ id: string; name: string; sku: string; kindName: string; unit: string; onHand: unknown; costPrice: unknown; value: unknown }[]>`
      SELECT i.id, i.name, i.sku, k.name AS "kindName", u.name AS unit, ${ON_HAND} AS "onHand", i."costPrice", ${VALUE} AS value
      ${stockFrom(co)} ${valuationWhere(co, f)} ORDER BY i.name, i.id LIMIT ${take} OFFSET ${skip}`;
    return rows.map((r) => ({
      itemId: r.id, name: r.name, sku: r.sku, kindName: r.kindName, unit: r.unit, onHand: q3(r.onHand), costPrice: m2(r.costPrice), value: m2(r.value),
      noCost: dec(r.costPrice).isZero() && dec(r.onHand).gt(ZERO), href: `/stock/${r.id}`,
    }));
  },
  count: async (client, co, f) => (await client.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${stockFrom(co)} ${valuationWhere(co, f)}`)[0].n,
  totals: async (client, co, f) => {
    const [r] = await client.$queryRaw<{ n: number; value: unknown }[]>`
      SELECT count(*)::int AS n, COALESCE(SUM(${VALUE}), 0) AS value ${stockFrom(co)} ${valuationWhere(co, f)}`;
    return { count: r.n, value: m2(r.value) };
  },
  chart: async (client, co, f) => {
    const kinds = await client.$queryRaw<{ id: string; name: string; n: number; value: unknown; nocost: number }[]>`
      SELECT k.id, k.name, count(*)::int AS n, COALESCE(SUM(${VALUE}), 0) AS value,
        (count(*) FILTER (WHERE i."costPrice" = 0 AND ${ON_HAND} > 0))::int AS nocost
      ${stockFrom(co)} ${valuationWhere(co, f)} GROUP BY k.id, k.name ORDER BY value DESC, k.name, k.id`;
    const kind = (k: (typeof kinds)[number]) => ({ kindId: k.id as string | null, kindName: k.name, count: k.n, value: m2(k.value) });
    const rest = kinds.slice(8);
    return {
      byKind: [...kinds.slice(0, 8).map(kind), ...(rest.length ? [{ kindId: null, kindName: "Other types", count: rest.reduce((a, k) => a + k.n, 0), value: m2(sumOf(rest.map((k) => dec(k.value)))) }] : [])],
      noCostCount: kinds.reduce((a, k) => a + k.nocost, 0),
    };
  },
  basis: () => BASIS.valuation(),
  headers: ["Item", "SKU", "Type", "Unit", "On hand", "Cost price", "Value", "Note"],
  cells: (r) => [r.name, r.sku, r.kindName, r.unit, r.onHand, r.costPrice, r.value, r.noCost ? "No cost price" : ""],
  totalCells: (t) => ["Total", counted(t.count, "item"), "", "", "", "", t.value, ""],
  file: (_f, today) => `stock-valuation_${today}.csv`,
};

type MovementFilter = Range & StockFilter;

/** One row per item with any stock line up to `to`; opening, in and out are sums of the signed lines. */
const movementSql = (co: string, f: MovementFilter) => Prisma.sql`
  WITH a AS (
    SELECT m."itemId",
      COALESCE(SUM(m.quantity) FILTER (WHERE m."createdAt" < ${istStart(f.from)}), 0) AS opening,
      COALESCE(SUM(m.quantity) FILTER (WHERE m."createdAt" >= ${istStart(f.from)} AND m.quantity > 0), 0) AS "in",
      COALESCE(-SUM(m.quantity) FILTER (WHERE m."createdAt" >= ${istStart(f.from)} AND m.quantity < 0), 0) AS "out"
    FROM "StockMovement" m WHERE m."companyId" = ${co} AND m."createdAt" < ${istEnd(f.to)} GROUP BY m."itemId")
  SELECT i.id, i.name, i.sku, u.name AS unit, a.opening, a."in", a."out", a.opening + a."in" - a."out" AS closing
  FROM a JOIN "Item" i ON i.id = a."itemId" AND i."companyId" = ${co}
  JOIN "Unit" u ON u.id = i."unitId" AND u."companyId" = ${co}
  ${whereAll(co, [Prisma.sql`(a.opening <> 0 OR a."in" <> 0 OR a."out" <> 0)`, ...itemFilters(f)])}`;

const movementDef: Def<MovementFilter, MovementRow, { count: number }, MovementChart> = {
  access: "report.basic",
  parse: withRange(movementInput),
  rows: async (client, co, f, skip, take) => {
    const rows = await client.$queryRaw<{ id: string; name: string; sku: string; unit: string; opening: unknown; in: unknown; out: unknown; closing: unknown }[]>`
      ${movementSql(co, f)} ORDER BY i.name, i.id LIMIT ${take} OFFSET ${skip}`;
    return rows.map((r) => ({ itemId: r.id, name: r.name, sku: r.sku, unit: r.unit, opening: q3(r.opening), in: q3(r.in), out: q3(r.out), closing: q3(r.closing), href: `/stock/${r.id}` }));
  },
  count: async (client, co, f) => (await client.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (${movementSql(co, f)}) x`)[0].n,
  totals: async (client, co, f) => ({ count: await movementDef.count(client, co, f) }),
  chart: async (client, co, f) => {
    if (!f.itemId) return { series: null };
    const [item, months] = await Promise.all([
      client.$queryRaw<{ unit: string; opening: unknown }[]>`
        SELECT u.name AS unit, (SELECT SUM(m.quantity) FROM "StockMovement" m WHERE m."companyId" = ${co} AND m."itemId" = i.id AND m."createdAt" < ${istStart(f.from)}) AS opening
        FROM "Item" i JOIN "Unit" u ON u.id = i."unitId" AND u."companyId" = ${co} WHERE i.id = ${f.itemId} AND i."companyId" = ${co}`,
      client.$queryRaw<{ m: string; in: unknown; out: unknown }[]>`
        SELECT to_char((m."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS m,
          COALESCE(SUM(m.quantity) FILTER (WHERE m.quantity > 0), 0) AS "in", COALESCE(-SUM(m.quantity) FILTER (WHERE m.quantity < 0), 0) AS "out"
        FROM "StockMovement" m WHERE m."companyId" = ${co} AND m."itemId" = ${f.itemId} AND m."createdAt" >= ${istStart(f.from)} AND m."createdAt" < ${istEnd(f.to)} GROUP BY 1`,
    ]);
    if (!item.length) return { series: null };
    const by = new Map(months.map((x) => [x.m, x]));
    // closing: in hand at the end of the month (of the range, for its last month).
    let held = dec(item[0].opening ?? 0);
    const points = monthsOf(f).map((month) => {
      const x = by.get(month);
      held = held.plus(dec(x?.in ?? 0)).minus(dec(x?.out ?? 0));
      return { month, in: q3(x?.in), out: q3(x?.out), closing: q3(held) };
    });
    return { series: { unit: item[0].unit, points } };
  },
  basis: (f) => BASIS.movement(f),
  headers: ["Item", "SKU", "Unit", "Opening", "In", "Out", "Closing"],
  cells: (r) => [r.name, r.sku, r.unit, r.opening, r.in, r.out, r.closing],
  totalCells: (t) => ["Total", counted(t.count, "item"), "", "", "", ""],
  file: (f) => `stock-movement_${f.from}_${f.to}.csv`,
};

type LowFilter = { kindId?: string; q?: string; page: number };
const lowWhere = (co: string, f: LowFilter) =>
  whereAll(co, [...itemFilters(f), Prisma.sql`i."isActive"`, Prisma.sql`i."reorderLevel" > 0`, Prisma.sql`${ON_HAND} <= i."reorderLevel"`]);

const lowStockDef: Def<LowFilter, LowStockRow, { count: number }> = {
  access: "report.basic",
  parse: (i) => parse(lowStockInput, i),
  rows: async (client, co, f, skip, take) => {
    const rows = await client.$queryRaw<{ id: string; name: string; sku: string; unit: string; onHand: unknown; reorderLevel: unknown }[]>`
      SELECT i.id, i.name, i.sku, u.name AS unit, ${ON_HAND} AS "onHand", i."reorderLevel" ${stockFrom(co)} ${lowWhere(co, f)}
      ORDER BY i."reorderLevel" - ${ON_HAND} DESC, i.name, i.id LIMIT ${take} OFFSET ${skip}`;
    return rows.map((r) => ({
      itemId: r.id, name: r.name, sku: r.sku, unit: r.unit, onHand: q3(r.onHand), reorderLevel: q3(r.reorderLevel), shortBy: q3(dec(r.reorderLevel).minus(dec(r.onHand))), href: `/items/${r.id}`,
    }));
  },
  count: async (client, co, f) => (await client.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${stockFrom(co)} ${lowWhere(co, f)}`)[0].n,
  totals: async (client, co, f) => ({ count: await lowStockDef.count(client, co, f) }),
  basis: () => BASIS.lowStock(),
  headers: ["Item", "SKU", "Unit", "On hand", "Reorder level", "Short by"],
  cells: (r) => [r.name, r.sku, r.unit, r.onHand, r.reorderLevel, r.shortBy],
  totalCells: (t) => ["Total", counted(t.count, "item"), "", "", "", ""],
  file: (_f, today) => `low-stock_${today}.csv`,
};

// ---------- R10: production output ----------

type ProductionFilter = Range & { outputItemId?: string; page: number };
// Active runs, by the date of the run: an order made in parts counts each part when it was made.
const productionSql = (co: string, f: ProductionFilter) => Prisma.sql`
  FROM "ProductionRun" r JOIN "ProductionOrder" o ON o.id = r."orderId" AND o."companyId" = ${co}
  WHERE r."companyId" = ${co} AND r.status = 'ACTIVE'
  AND r.date >= ${f.from}::date AND r.date <= ${f.to}::date ${f.outputItemId ? Prisma.sql`AND o."outputItemId" = ${f.outputItemId}` : Prisma.empty}`;

const productionDef: Def<ProductionFilter, ProductionRow, { orders: number; componentCost: string }, ProductionChart> = {
  access: "report.full",
  parse: withRange(productionInput),
  rows: async (client, co, f, skip, take) => {
    const rows = await client.$queryRaw<{ recipeId: string; outputItemId: string; name: string; unit: string; orders: number; good: unknown; rejected: unknown; cost: unknown }[]>`
      SELECT o."recipeId", (array_agg(o."outputItemId" ORDER BY r.date DESC, r."createdAt" DESC))[1] AS "outputItemId",
        (array_agg(o."outputItemName" ORDER BY r.date DESC, r."createdAt" DESC))[1] AS name, (array_agg(o."outputUnitName" ORDER BY r.date DESC, r."createdAt" DESC))[1] AS unit,
        count(DISTINCT o.id)::int AS orders, SUM(r."goodQuantity") AS good, SUM(r."rejectedQuantity") AS rejected, SUM(r."materialCost") AS cost
      ${productionSql(co, f)} GROUP BY o."recipeId" ORDER BY 3, o."recipeId" LIMIT ${take} OFFSET ${skip}`;
    return rows.map((r) => ({
      recipeId: r.recipeId, outputItemId: r.outputItemId, outputItemName: r.name, unit: r.unit, orders: r.orders, quantity: q3(r.good), rejected: q3(r.rejected), componentCost: m2(r.cost),
      href: `/production/recipes/${r.recipeId}/edit`,
    }));
  },
  count: async (client, co, f) => (await client.$queryRaw<{ n: number }[]>`SELECT count(DISTINCT o."recipeId")::int AS n ${productionSql(co, f)}`)[0].n,
  totals: async (client, co, f) => {
    const [r] = await client.$queryRaw<{ orders: number; cost: unknown }[]>`SELECT count(DISTINCT o.id)::int AS orders, COALESCE(SUM(r."materialCost"), 0) AS cost ${productionSql(co, f)}`;
    return { orders: r.orders, componentCost: m2(r.cost) };
  },
  chart: async (client, co, f) => {
    const months = await client.$queryRaw<{ m: string; orders: number; quantity: unknown }[]>`
      SELECT to_char(r.date, 'YYYY-MM') AS m, count(DISTINCT o.id)::int AS orders, SUM(r."goodQuantity") AS quantity
      ${productionSql(co, f)} GROUP BY 1`;
    const by = new Map(months.map((x) => [x.m, x]));
    return { byMonth: monthsOf(f).map((month) => ({ month, orders: by.get(month)?.orders ?? 0, quantity: f.outputItemId ? q3(by.get(month)?.quantity) : null })) };
  },
  basis: (f) => BASIS.production(f),
  headers: ["Item made", "Unit", "Orders", "Good", "Rejected", "Component cost"],
  cells: (r) => [r.outputItemName, r.unit, String(r.orders), r.quantity, r.rejected, r.componentCost],
  totalCells: (t) => ["Total", "", String(t.orders), "", "", t.componentCost],
  file: (f) => `production_${f.from}_${f.to}.csv`,
};

// ---------- The screen functions ----------

export const salesRegister = screen(salesDef);
export const purchaseRegister = screen(purchaseDef);
export const receivablesAgeing = screen(ageingDef("RECEIVED"));
export const payablesAgeing = screen(ageingDef("PAID"));
export const statement = screen(statementDef, (f) => ({ contact: { id: f.contactId, name: f.resolved?.name ?? "", phone: f.resolved?.phone ?? null }, side: f.resolved?.side ?? ("RECEIVABLE" as Side) }));
export const stockValuation = screen(valuationDef);
export const stockMovement = screen(movementDef);
export const lowStock = screen(lowStockDef);
export const productionOutput = screen(productionDef);

/** The GST summary has one row per month and no pages. */
export function gstSummary(ctx: Ctx, input: unknown): Promise<ReportResult<GstSummary>> {
  return run(ctx, gstDef.access, async (ctx, client) => {
    const f = gstDef.parse(input);
    const [rows, totals] = await Promise.all([gstDef.rows(client, ctx.companyId, f, 0, Infinity), gstDef.totals(client, ctx.companyId, f)]);
    return { rows, totals, basis: gstDef.basis(f), note: GST_NOTE };
  });
}

/** The reports this role may open, for the hub and the menu. */
/** Profit by month, item and customer. Not a ReportId: no paging and no CSV. */
export function profitReport(ctx: Ctx, input: unknown): Promise<ReportResult<ProfitReport>> {
  return run(ctx, "report.full", async (ctx, client) => {
    // shortcut: the range is read whole and grouped here; group in SQL when a year passes ~100k invoice lines.
    const f = withRange(rangeInput)(input);
    const rows = (await profitRows(client, ctx.companyId, f.from, f.to)).sort((a, b) => a.date.getTime() - b.date.getTime());
    const figures = (list: ProfitRow[]) => {
      const p = profitOf(list);
      return { sales: m2(p.sales), cost: m2(p.cost), profit: m2(p.amount), marginPercent: p.marginPercent };
    };
    const known = rows.filter((r) => !r.missing);
    const groups = (key: (r: ProfitRow) => string) => {
      const by = new Map<string, ProfitRow[]>();
      for (const r of known) by.set(key(r), [...(by.get(key(r)) ?? []), r]);
      return by;
    };
    const best = <T extends { profit: string }>(list: T[]) => list.sort((a, b) => Number(b.profit) - Number(a.profit));
    const months = groups((r) => day(r.date).slice(0, 7));
    const all = profitOf(rows);
    return {
      from: f.from, to: f.to,
      totals: { ...figures(rows), invoices: all.invoices, leftOut: all.invoices - all.covered },
      byMonth: monthsOf(f).map((month) => ({ month, ...figures(months.get(month) ?? []) })),
      byItem: best([...groups((r) => r.itemId)].map(([itemId, list]) => ({
        itemId, itemName: list[list.length - 1].itemName, quantity: q3(sumOf(list.map((r) => new Decimal(r.quantity)))), ...figures(list),
      }))),
      byCustomer: best([...groups((r) => r.contactId)].map(([contactId, list]) => ({ contactId, customer: list[0].customer, ...figures(list) }))),
      basis: BASIS.profit(f),
    };
  });
}

export function listAvailableReports(ctx: Ctx): Promise<ReportResult<ReportId[]>> {
  return run(ctx, "report.basic", async (_ctx, _client, role) => (isManager(role) ? [...REPORT_IDS] : [...BASIC_REPORTS]));
}

/** Every active item, whatever its type: the item pickers of the movement and production reports. */
export function searchReportItems(ctx: Ctx, input: unknown): Promise<ReportResult<ReportItemOption[]>> {
  const f = lookupInput.parse(input ?? {});
  return run(ctx, "report.basic", async (_ctx, client) => {
    const rows = await client.item.findMany({
      where: { isActive: true, ...(f.q ? { OR: [{ name: containsText(f.q) }, { sku: containsText(f.q) }] } : {}) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: f.limit,
      select: { id: true, name: true, sku: true },
    });
    return rows;
  });
}

// ---------- CSV export ----------

// The rows and cells of every report have different types; the export only moves them from rows to cells.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const DEFS: Record<ReportId | GstPart, Def<any, any, any, any>> = {
  ...gstPartDefs,
  "sales-register": salesDef, "purchase-register": purchaseDef, "gst-summary": gstDef, receivables: ageingDef("RECEIVED"), payables: ageingDef("PAID"),
  statement: statementDef, "stock-valuation": valuationDef, "stock-movement": movementDef, "low-stock": lowStockDef, production: productionDef,
};

// shortcut: counted in memory per server instance (serverless, so only approximate); use a database counter with the pilot-gate rate limits.
const EXPORTS_PER_MINUTE = 10;
const exportHits = new Map<string, number[]>();
export function exportAllowed(userId: string, now = Date.now()): boolean {
  const recent = (exportHits.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= EXPORTS_PER_MINUTE) {
    exportHits.set(userId, recent);
    return false;
  }
  exportHits.set(userId, [...recent, now]);
  return true;
}

/** The whole filtered report as rows of cells (header first, totals last), read 1,000 rows at a time. Refuses over 50,000 rows. */
export function exportReport(ctx: Ctx, input: unknown): Promise<ReportResult<ExportFile>> {
  const p = exportInput.safeParse(input ?? {});
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  const d = DEFS[p.data.report];
  return run(ctx, d.access, async (ctx, client) => {
    const co = ctx.companyId;
    if (!exportAllowed(ctx.userId)) throw new ReportRefusal(refuse.rate());
    const parsed = d.parse(input);
    const f = d.resolve ? await d.resolve(client, co, parsed) : parsed;
    const n = await d.count(client, co, f);
    if (n > MAX_EXPORT_ROWS) throw new ReportRefusal(refuse.tooMany(n));
    const totals = await d.totals(client, co, f);
    async function* lines() {
      yield d.headers as string[];
      // The next batch is asked for while this one is being written out (its start is known once this one has arrived).
      const next = (read: number, last?: unknown) => (read < n ? d.rows(client, co, f, d.keyset ? 0 : read, EXPORT_BATCH, last) : Promise.resolve([]));
      let read = 0;
      let batch = await next(0);
      while (batch.length) {
        read += batch.length;
        const ahead = next(read, batch.at(-1));
        for (const r of batch) yield d.cells(r);
        batch = await ahead;
      }
      yield d.totalCells(totals);
      if (d.tail) yield d.tail;
    }
    return { filename: d.file(f, todayIst()), rows: lines() };
  });
}
