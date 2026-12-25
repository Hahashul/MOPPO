import { isoDate } from "@/backend/lib/date";
import { z } from "zod";
import { financialYear } from "@/backend/lib/numbering";
import { Refusal, type ServiceResult } from "@/backend/lib/result";
import { todayIst } from "@/backend/modules/payments/schema";

// The reports module's contract (docs/T11_CONTRACT.md): every input and output,
// the error codes and the one-line "how this was worked out" sentences. Reports
// write nothing. Money is plain decimal text with 2 places, quantities 3.

// ---------- Errors ----------

export type ReportError = {
  code: "FORBIDDEN" | "INVALID" | "RANGE_TOO_LONG" | "NOT_FOUND" | "TOO_MANY_ROWS" | "RATE_LIMITED" | "RETRY";
  message: string;
  field?: string;
};
export type ReportResult<T> = ServiceResult<T, ReportError>;

/** Thrown inside a report to stop it; the service returns its error. */
export class ReportRefusal extends Refusal<ReportError> {}

export const REPORT_PAGE_SIZE = 50;
export const MAX_RANGE_DAYS = 731;
export const MAX_EXPORT_ROWS = 50_000;
export const EXPORT_BATCH = 5_000; // fewer round trips to the database; 5,000 rows of cells is a few MB

export const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export const refuse = {
  busy: (): ReportError => ({ code: "RETRY", message: "The report is busy. Try again in a moment." }),
  retry: (): ReportError => ({ code: "RETRY", message: "We couldn't load the report. Try again." }),
  invalid: (message: string, field?: string): ReportError => ({ code: "INVALID", message, field }),
  tooLong: (): ReportError => ({ code: "RANGE_TOO_LONG", message: "Choose a range of up to 2 years.", field: "to" }),
  contact: (): ReportError => ({ code: "NOT_FOUND", message: "This contact doesn't exist. Choose one from the list.", field: "contactId" }),
  tooMany: (n: number): ReportError => ({
    code: "TOO_MANY_ROWS", message: `This report has ${n} rows. Choose a shorter range; the limit is ${MAX_EXPORT_ROWS.toLocaleString("en-US")}.`,
  }),
  rate: (): ReportError => ({ code: "RATE_LIMITED", message: "Too many exports. Wait a minute and try again." }),
};

export function invalidFrom(issues: readonly { message: string; path: readonly PropertyKey[] }[]): ReportError {
  const [first] = issues;
  return refuse.invalid(first.message, first.path.length ? first.path.map(String).join(".") : undefined);
}

// ---------- Dates (India's clock) ----------

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

const ms = (day: string) => Date.parse(`${day}T00:00:00.000Z`);
export const addDays = (day: string, n: number) => new Date(ms(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY_MS);

/** The moment a day starts on India's clock, for timestamp columns. */
export const istStart = (day: string) => new Date(ms(day) - IST_OFFSET_MS);
/** The first moment after a day on India's clock: timestamps compare `< istEnd(to)`. */
export const istEnd = (day: string) => istStart(addDays(day, 1));

/** 1 April of the financial year that `today` falls in. */
export function fyStart(today: string): string {
  const year = Number(financialYear(new Date(`${today}T12:00:00.000Z`)).slice(0, 4));
  return `${year}-04-01`;
}

export type Range = { from: string; to: string };

/** The range with defaults (1 April to today), or the refusal for a reversed or over-long one. */
export function rangeOf(input: { from?: string; to?: string }, now = new Date()): Range {
  const today = todayIst(now);
  const from = input.from ?? fyStart(today);
  const to = input.to ?? today;
  if (to < from) throw new ReportRefusal(refuse.invalid("The end date can't be before the start date.", "to"));
  if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new ReportRefusal(refuse.tooLong());
  return { from, to };
}

/** Every calendar month (YYYY-MM) the range touches. */
export function monthsOf({ from, to }: Range): string[] {
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)); `${y}-${String(m).padStart(2, "0")}` <= to.slice(0, 7); m === 12 ? (y++, (m = 1)) : m++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return out;
}

export const BUCKETS = ["b0_30", "b31_60", "b61_90", "b90plus"] as const;

// ---------- Which reports exist ----------

export const REPORT_IDS = [
  "sales-register", "purchase-register", "gst-summary", "receivables", "payables",
  "statement", "stock-valuation", "stock-movement", "low-stock", "production",
] as const;
export type ReportId = (typeof REPORT_IDS)[number];
/** The parts of the "For your accountant" page that download as CSV (`gstReturn` shows them). */
export const GST_PARTS = ["gst-invoices", "gst-b2c", "gst-hsn", "gst-documents"] as const;
export type GstPart = (typeof GST_PARTS)[number];
/** What staff may open. */
export const BASIC_REPORTS: readonly ReportId[] = ["sales-register", "stock-movement", "low-stock"];

// ---------- Inputs (unknown keys are ignored; bad values are INVALID with their field) ----------

const id = (message: string) => z.string({ message }).trim().min(1, message).max(40, message);
const day = (name: string) => z.string({ message: `Enter the ${name} date.` }).trim().refine(isoDate, `Enter a valid ${name} date.`);
const dates = { from: day("start").optional(), to: day("end").optional() };
const page = z.number({ message: "Page must be a whole number from 1." }).int().min(1).default(1);
const optionalId = id("Choose from the list.").optional();
const text = z.string().trim().max(100).optional();

export const registerInput = z.object({ ...dates, contactId: optionalId, includeCancelled: z.boolean().default(true), page });
export const rangeInput = z.object({ ...dates });
export const ageingInput = z.object({ contactId: optionalId, page });
export const statementInput = z.object({ contactId: id("Choose a contact."), side: z.enum(["RECEIVABLE", "PAYABLE"], { message: "Choose receivable or payable." }).optional(), ...dates, page });
export const valuationInput = z.object({
  itemId: optionalId, kindId: optionalId, q: text, includeZero: z.boolean().default(false),
  status: z.enum(["active", "archived", "all"], { message: "Choose active, archived or all." }).default("active"), page,
});
export const movementInput = z.object({ ...dates, itemId: optionalId, kindId: optionalId, q: text, page });
export const lowStockInput = z.object({ kindId: optionalId, q: text, page });
export const productionInput = z.object({ ...dates, outputItemId: optionalId, page });
// Left out: last month.
export const gstMonthInput = z.object({ month: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month.").optional() });
export const exportInput = z.object({ report: z.enum([...REPORT_IDS, ...GST_PARTS], { message: "Choose a report." }) }).loose();

// ---------- Outputs ----------

type DecimalText = string; // exact decimal as text: money "11800.00", quantities "12.500"
export type Page<R, T> = { rows: R[]; totals: T; page: number; pageCount: number; total: number; basis: string };

export type SalesRow = {
  saleId: string; date: string; number: string; contactId: string; buyerName: string; buyerGstin: string | null; supplyType: "INTRA" | "INTER" | "NONE";
  taxable: DecimalText; cgst: DecimalText; sgst: DecimalText; igst: DecimalText; total: DecimalText; status: "ISSUED" | "CANCELLED"; href: string;
};
// Chart fields (contract section 12): extra series of the same call, over the whole filtered set.
export type ByMonth = { month: string; total: DecimalText; count: number }[];
export type TopContact = { contactId: string; name: string; total: DecimalText; href: string };
export type SalesChart = { byMonth: ByMonth; topCustomers: TopContact[]; customerCount: number };
export type PurchaseChart = { byMonth: ByMonth; topSuppliers: TopContact[]; supplierCount: number };
export type AgeingChart = {
  buckets: { b0_30: DecimalText; b31_60: DecimalText; b61_90: DecimalText; b90plus: DecimalText };
  topContacts: { contactId: string; contactName: string; open: DecimalText; statementHref: string }[];
};
export type ValuationChart = { byKind: { kindId: string | null; kindName: string; count: number; value: DecimalText }[]; noCostCount: number };
export type MovementChart = { series: null | { unit: string; points: { month: string; in: DecimalText; out: DecimalText; closing: DecimalText }[] } };
export type ProductionChart = { byMonth: { month: string; orders: number; quantity: DecimalText | null }[] };

export type SalesTotals = { count: number; taxable: DecimalText; cgst: DecimalText; sgst: DecimalText; igst: DecimalText; total: DecimalText };

export type PurchaseRow = {
  purchaseId: string; date: string; number: string; billNo: string; supplierId: string; supplierName: string; supplierGstin: string | null; supplyType: "INTRA" | "INTER";
  taxable: DecimalText; cgst: DecimalText; sgst: DecimalText; igst: DecimalText; roundOff: DecimalText; total: DecimalText; status: "RECEIVED" | "CANCELLED"; href: string;
};
export type PurchaseTotals = SalesTotals & { roundOff: DecimalText };

export type GstMonth = {
  month: string; outTaxable: DecimalText; billOfSupplyValue: DecimalText; outCgst: DecimalText; outSgst: DecimalText; outIgst: DecimalText;
  inTaxable: DecimalText; inCgst: DecimalText; inSgst: DecimalText; inIgst: DecimalText;
  ncCgst: DecimalText; ncSgst: DecimalText; ncIgst: DecimalText; inRoundOff: DecimalText; netPayable: DecimalText;
  outTax: DecimalText; inTaxClaimable: DecimalText; // for the chart: all output tax, all claimable input tax
};
export type GstTotals = Omit<GstMonth, "month">;
export type GstSummary = { rows: GstMonth[]; totals: GstTotals; basis: string; note: string };
export const GST_NOTE = "For your accountant to file. Moppo does not file GST.";

type GstMoney = { taxable: DecimalText; cgst: DecimalText; sgst: DecimalText; igst: DecimalText; total: DecimalText };
export type GstDoc = "INVOICE" | "SALE_CREDIT" | "SALE_DEBIT";
/** A B2B or large B2C document, one row per tax rate. Credit notes are negative. */
export type GstInvoiceRow = GstMoney & {
  class: "B2B" | "B2CL"; doc: GstDoc; number: string; date: string; originalNumber: string | null; documentTotal: DecimalText;
  buyerName: string; gstin: string | null; stateCode: string | null; stateName: string | null; rate: DecimalText; href: string;
};
/** Small B2C, netted by state and rate. */
export type GstB2cRow = GstMoney & { stateCode: string | null; stateName: string | null; supplyType: "INTRA" | "INTER"; rate: DecimalText };
export type GstHsnRow = GstMoney & {
  section: "B2B" | "B2C" | "BOS"; hsn: string | null; fromItem: boolean; unitCode: string | null; rate: DecimalText; quantity: DecimalText;
};
export type GstDocumentRow = { type: GstDoc; series: string; first: string; last: string; total: number; cancelled: number; net: number; otherMonths: number };
export type GstFix = { number: string; href: string; itemName: string; itemHref: string; noHsn: boolean; noUnit: boolean };
export type GstReturn = {
  month: string; open: boolean; digits: 4 | 6; basis: string; note: string;
  split: { b2b: GstMoney; b2cLarge: GstMoney; b2cSmall: GstMoney; billOfSupply: GstMoney; total: GstMoney };
  invoices: GstInvoiceRow[]; b2c: GstB2cRow[]; hsn: GstHsnRow[]; documents: GstDocumentRow[];
  needsFixing: GstFix[];
  returnsWaiting: number; // supplier returns not counted until the supplier's credit note arrives
};

export type AgeingRow = {
  contactId: string; contactName: string; b0_30: DecimalText; b31_60: DecimalText; b61_90: DecimalText; b90plus: DecimalText;
  open: DecimalText; onAccount: DecimalText; net: DecimalText; statementHref: string;
};
export type AgeingTotals = Omit<AgeingRow, "contactId" | "contactName" | "statementHref">;

export type StatementRow = {
  date: string | null; type: "OPENING" | "INVOICE" | "BILL" | "RECEIPT" | "PAYMENT" | "CREDIT_NOTE" | "DEBIT_NOTE" | "SUPPLIER_RETURN" | "OLD_BILL" | "REFUND" | "SET_OFF"; number: string | null; ref: string | null;
  debit: DecimalText; credit: DecimalText; balance: DecimalText; href: string | null;
};
export type StatementTotals = { opening: DecimalText; debit: DecimalText; credit: DecimalText; closing: DecimalText };
export type Statement = Page<StatementRow, StatementTotals> & { contact: { id: string; name: string; phone: string | null }; side: "RECEIVABLE" | "PAYABLE" };

export type ValuationRow = {
  itemId: string; name: string; sku: string; kindName: string; unit: string; onHand: DecimalText; costPrice: DecimalText; value: DecimalText; noCost: boolean; href: string;
};
export type MovementRow = {
  itemId: string; name: string; sku: string; unit: string; opening: DecimalText; in: DecimalText; out: DecimalText; closing: DecimalText; href: string;
};
export type LowStockRow = {
  itemId: string; name: string; sku: string; unit: string; onHand: DecimalText; reorderLevel: DecimalText; shortBy: DecimalText; href: string;
};
export type ProductionRow = {
  recipeId: string; outputItemId: string; outputItemName: string; unit: string; orders: number; quantity: DecimalText /* good */; rejected: DecimalText; componentCost: DecimalText; href: string;
};

export type ExportFile = { filename: string; rows: AsyncIterable<string[]> };

// ---------- "How this was worked out", one sentence per result ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-04-01" as "1 Apr 2026". */
export const longDay = (d: string) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const span = (r: Range) => `${longDay(r.from)} to ${longDay(r.to)}`;

export const BASIS = {
  sales: (r: Range) => `Sum of issued invoices dated ${span(r)}. Cancelled invoices are listed at 0 and not counted.`,
  purchases: (r: Range) => `Sum of received bills dated ${span(r)}. Cancelled bills are listed at 0 and not counted.`,
  gst: (r: Range) =>
    `By month, from issued invoices, credit and debit notes and received bills dated ${span(r)}. Supplier returns count in the month of the supplier's credit note. Input tax is only what your bills mark as claimable.`,
  gstReturn: (r: Range) => `Issued invoices, credit notes and debit notes dated ${span(r)}. Credit notes take away.`,
  receivables: (today: string) => `Open amounts of issued invoices, by invoice date, as of ${longDay(today)}.`,
  payables: (today: string) => `Open amounts of received bills, by bill date, as of ${longDay(today)}.`,
  statement: (r: Range, side: "RECEIVABLE" | "PAYABLE") =>
    `Every ${side === "RECEIVABLE" ? "invoice, receipt and note" : "bill and payment"} dated ${span(r)}, with the balance carried from before.`,
  valuation: () => "On hand times the item's current cost price.",
  movement: (r: Range) => `Stock lines dated ${span(r)}: opening, what came in, what went out, and closing.`,
  lowStock: () => "Active items at or below their reorder level now.",
  profit: (r: Range) => `Sales before tax minus the saved cost of what went out, for invoices and notes dated ${span(r)}. Damaged returns keep their cost. Invoices with no saved cost are left out.`,
  production: (r: Range) => `Good and rejected pieces and part cost of production runs dated ${span(r)}, per recipe. Cancelled runs are left out.`,
};

/** One choice in a report's item picker. */
export type ReportItemOption = { id: string; name: string; sku: string };

// ---------- Profit (owner and admin). Money is a string with 2 decimals, before tax. ----------

export type ProfitFigures = { sales: string; cost: string; profit: string; marginPercent: number };
export type ProfitReport = Range & {
  totals: ProfitFigures & { invoices: number; leftOut: number }; // leftOut of `invoices` have no saved cost and are not counted
  byMonth: ({ month: string } & ProfitFigures)[]; // every month of the range
  byItem: ({ itemId: string; itemName: string; quantity: string } & ProfitFigures)[]; // highest profit first
  byCustomer: ({ contactId: string; customer: string } & ProfitFigures)[]; // highest profit first
  basis: string;
};
