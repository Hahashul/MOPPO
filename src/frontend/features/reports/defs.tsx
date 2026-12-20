import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import { cn } from "cn";
import { BarChart3Icon, FactoryIcon, FileTextIcon, ReceiptTextIcon, WarehouseIcon } from "lucide-react";
import {
  gstSummaryAction, lowStockAction, payablesAgeingAction, productionOutputAction, purchaseRegisterAction, receivablesAgeingAction,
  salesRegisterAction, statementAction, stockMovementAction, stockValuationAction,
} from "@/backend/modules/reports/actions";
import type {
  AgeingRow, AgeingTotals, GstMonth, LowStockRow, MovementRow, Page, ProductionRow, PurchaseRow, PurchaseTotals, ReportId, ReportResult,
  SalesRow, SalesTotals, Statement, StatementRow, StatementTotals, ValuationRow,
} from "@/backend/modules/reports/schema";
import { Badge } from "@/frontend/components/ui/badge";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";
import type { FilterFields } from "./ReportFilters";
import { dateText, isZero, money, moneyOrDash, monthDates, monthText, qty } from "./format";
import { ReportTable, type Detail } from "./view";

export type Ctx = { today: string; fy: string; contact: { id: string; name: string; code: string | null; type: "CUSTOMER" | "SUPPLIER" | "BOTH" } | null };
export type Mode = "screen" | "print";

export type View = {
  total: number;
  page: number;
  pageCount: number;
  basis: string;
  note?: string;
  strip: Detail[];
  stripNote?: string;
  heading?: { title: string; caption: string };
  /** Under the table, above the basis line. */
  after?: ReactNode;
  /** The table of the page (screen) or of every row (print); `empty` fills a screen table with no rows. */
  table: (mode: Mode, empty: ReactNode) => ReactNode;
};

type Icon = ComponentType<{ className?: string }>;

export type Def = {
  id: ReportId;
  title: string;
  landscape: boolean;
  caption: (c: Ctx) => string;
  fields: (c: Ctx) => FilterFields;
  /** Shown when the report has no rows and no filter is set. */
  empty: { icon: Icon; title: string; description?: string; action?: { label: string; href: string } };
  /** `all`: every page, for the print view. */
  run: (input: Record<string, unknown>, all: boolean, c: Ctx) => Promise<ReportResult<View>>;
};

/** Paged reports differ in their columns, their totals and nothing else. */
function paged<R, T, D extends Page<R, T> = Page<R, T>>(o: {
  load: (input: Record<string, unknown>) => Promise<ReportResult<D>>;
  columns: (rows: R[], c: Ctx) => RecordColumn<R>[];
  key: (r: R) => string;
  href?: (r: R) => string | null;
  strip: (t: T) => Detail[];
  stripNote?: string;
  foot?: (t: T, total: number) => Record<string, ReactNode>;
  after?: (rows: R[]) => ReactNode;
  heading?: (d: D, c: Ctx) => { title: string; caption: string };
}): Def["run"] {
  return async (input, all, c) => {
    const first = await o.load(input);
    if (!first.ok) return first;
    const rows = [...first.data.rows];
    if (all) {
      for (let p = 2; p <= first.data.pageCount; p++) {
        const next = await o.load({ ...input, page: p });
        if (!next.ok) return next;
        rows.push(...next.data.rows);
      }
    }
    const d = first.data;
    return {
      ok: true,
      data: {
        total: d.total, page: d.page, pageCount: d.pageCount, basis: d.basis,
        strip: o.strip(d.totals), stripNote: o.stripNote, heading: o.heading?.(d, c), after: o.after?.(rows),
        table: (mode, empty) => {
          const columns = o.columns(rows, c);
          return mode === "print" ? (
            <ReportTable print columns={columns} rows={rows} getKey={o.key} foot={o.foot?.(d.totals, d.total)} />
          ) : (
            <RecordTable columns={columns} rows={rows} getKey={o.key} rowHref={o.href} empty={empty} />
          );
        },
      },
    };
  };
}

// ---------- cells ----------

const muted = (cancelled: boolean, node: ReactNode) => (cancelled ? <span className="text-muted-foreground">{node}</span> : node);
const two = (head: ReactNode, sub: ReactNode, dim = false) => (
  <>
    <span className={cn("block max-w-36 truncate sm:max-w-xs", dim && "text-muted-foreground")}>{head}</span>
    <span className="block text-xs font-normal text-muted-foreground">{sub}</span>
  </>
);
const clip = (node: ReactNode) => <span className="block max-w-40 truncate sm:max-w-xs">{node}</span>;
const MONEY: RecordColumn<never>["align"] = "right";

function moneyColumns<R extends { status: string } & Record<"taxable" | "cgst" | "sgst" | "igst" | "total", string>>(): RecordColumn<R>[] {
  const c = (key: "taxable" | "cgst" | "sgst" | "igst" | "total", header: string, show: (t: string) => string): RecordColumn<R> => ({
    key, header, align: MONEY, cell: (r) => muted(r.status === "CANCELLED", show(r[key])),
  });
  return [c("taxable", "Taxable value (₹)", money), c("cgst", "CGST", moneyOrDash), c("sgst", "SGST", moneyOrDash), c("igst", "IGST", moneyOrDash)];
}

const cancelledChip = <R extends { status: string }>(rows: R[]): RecordColumn<R>[] =>
  rows.some((r) => r.status === "CANCELLED")
    ? [{ key: "status", header: "Status", cell: (r) => (r.status === "CANCELLED" ? <Badge className="text-muted-foreground">Cancelled</Badge> : null) }]
    : [];

const totalColumn = <R extends { status: string; total: string }>(): RecordColumn<R> => ({
  key: "total", header: "Total", align: "right", cell: (r) => muted(r.status === "CANCELLED", <span className="font-medium">{money(r.total)}</span>),
});

// ---------- registers ----------

const salesRegister: Def = {
  id: "sales-register", title: "Sales register", landscape: true,
  caption: () => "Invoices issued, with tax.",
  fields: (c) => ({ range: { from: c.fy, to: c.today }, contact: { kind: "customer", selected: null }, cancelled: true }),
  empty: { icon: ReceiptTextIcon, title: "No invoices in this period.", description: "Try a wider range." },
  run: paged<SalesRow, SalesTotals>({
    load: (i) => salesRegisterAction(i),
    key: (r) => r.saleId,
    href: (r) => r.href,
    columns: (rows) => [
      { key: "number", header: "Invoice", primary: true, cell: (r) => two(r.number, dateText(r.date), r.status === "CANCELLED") },
      { key: "buyer", header: "Buyer", cell: (r) => muted(r.status === "CANCELLED", clip(r.buyerName)) },
      ...moneyColumns<SalesRow>(),
      totalColumn<SalesRow>(),
      ...cancelledChip(rows),
    ],
    strip: (t) => [
      { label: "Count", value: t.count }, { label: "Taxable value (₹)", value: money(t.taxable) }, { label: "CGST", value: money(t.cgst) },
      { label: "SGST", value: money(t.sgst) }, { label: "IGST", value: money(t.igst) }, { label: "Total", value: money(t.total) },
    ],
    foot: (t) => ({ number: "Total", buyer: `${t.count} invoices`, taxable: money(t.taxable), cgst: money(t.cgst), sgst: money(t.sgst), igst: money(t.igst), total: money(t.total) }),
  }),
};

const purchaseRegister: Def = {
  id: "purchase-register", title: "Purchase register", landscape: true,
  caption: () => "Bills received, with tax.",
  fields: (c) => ({ range: { from: c.fy, to: c.today }, contact: { kind: "supplier", selected: null }, cancelled: true }),
  empty: { icon: ReceiptTextIcon, title: "No bills in this period.", description: "Try a wider range." },
  run: paged<PurchaseRow, PurchaseTotals>({
    load: (i) => purchaseRegisterAction(i),
    key: (r) => r.purchaseId,
    href: (r) => r.href,
    columns: (rows) => [
      { key: "number", header: "Bill", primary: true, cell: (r) => two(r.number, dateText(r.date), r.status === "CANCELLED") },
      { key: "billNo", header: "Bill no.", cell: (r) => muted(r.status === "CANCELLED", r.billNo) },
      { key: "supplier", header: "Supplier", cell: (r) => muted(r.status === "CANCELLED", clip(r.supplierName)) },
      ...moneyColumns<PurchaseRow>().slice(0, 4),
      { key: "roundOff", header: "Round-off", align: "right", cell: (r) => muted(r.status === "CANCELLED", moneyOrDash(r.roundOff)) },
      totalColumn<PurchaseRow>(),
      ...cancelledChip(rows),
    ],
    strip: (t) => [
      { label: "Count", value: t.count }, { label: "Taxable value (₹)", value: money(t.taxable) }, { label: "CGST", value: money(t.cgst) },
      { label: "SGST", value: money(t.sgst) }, { label: "IGST", value: money(t.igst) }, { label: "Round-off", value: money(t.roundOff) }, { label: "Total", value: money(t.total) },
    ],
    foot: (t) => ({
      number: "Total", supplier: `${t.count} bills`, taxable: money(t.taxable), cgst: money(t.cgst), sgst: money(t.sgst), igst: money(t.igst), roundOff: money(t.roundOff), total: money(t.total),
    }),
  }),
};

// ---------- GST summary ----------

const gstColumns: RecordColumn<GstMonth>[] = [
  { key: "month", header: "Month", primary: true, cell: (r) => monthText(r.month) },
  { key: "outTaxable", header: "Sales value (₹)", align: "right", cell: (r) => moneyOrDash(r.outTaxable) },
  { key: "billOfSupplyValue", header: "Bills of supply", align: "right", cell: (r) => moneyOrDash(r.billOfSupplyValue) },
  { key: "inTaxable", header: "Purchase value", align: "right", cell: (r) => moneyOrDash(r.inTaxable) },
  { key: "outCgst", header: "CGST", align: "right", cell: (r) => moneyOrDash(r.outCgst) },
  { key: "outSgst", header: "SGST", align: "right", cell: (r) => moneyOrDash(r.outSgst) },
  { key: "outIgst", header: "IGST", align: "right", cell: (r) => moneyOrDash(r.outIgst) },
  { key: "inCgst", header: "CGST", align: "right", cell: (r) => moneyOrDash(r.inCgst) },
  { key: "inSgst", header: "SGST", align: "right", cell: (r) => moneyOrDash(r.inSgst) },
  { key: "inIgst", header: "IGST", align: "right", cell: (r) => moneyOrDash(r.inIgst) },
  { key: "ncCgst", header: "CGST", align: "right", cell: (r) => moneyOrDash(r.ncCgst) },
  { key: "ncSgst", header: "SGST", align: "right", cell: (r) => moneyOrDash(r.ncSgst) },
  { key: "ncIgst", header: "IGST", align: "right", cell: (r) => moneyOrDash(r.ncIgst) },
  { key: "netPayable", header: "Net payable", align: "right", cell: (r) => <span className="font-medium">{money(r.netPayable)}</span> },
];
const GST_GROUPS = [
  { label: "", span: 1 }, { label: "Value", span: 3 }, { label: "Output tax", span: 3 }, { label: "Input tax, claimable", span: 3 }, { label: "Not claimable", span: 3 }, { label: "", span: 1 },
];

const gstSummary: Def = {
  id: "gst-summary", title: "GST summary", landscape: true,
  caption: () => "Tax by month, for your accountant.",
  fields: (c) => ({ range: { from: c.fy, to: c.today } }),
  empty: { icon: BarChart3Icon, title: "No sales or bills in this period.", description: "Try a wider range." },
  run: async (input) => {
    const res = await gstSummaryAction(input);
    if (!res.ok) return res;
    const { rows, totals, basis, note } = res.data;
    const none = [totals.outTaxable, totals.billOfSupplyValue, totals.inTaxable].every(isZero);
    const columns: RecordColumn<GstMonth>[] = [
      ...gstColumns,
      {
        key: "registers", header: "Registers",
        cell: (r) => {
          const d = monthDates(r.month);
          const q = `from=${d.from}&to=${d.to}`;
          return (
            <span className="flex gap-3 whitespace-nowrap">
              <Link className="text-primary hover:underline" href={`/reports/sales-register?${q}`}>Sales</Link>
              <Link className="text-primary hover:underline" href={`/reports/purchase-register?${q}`}>Purchases</Link>
            </span>
          );
        },
      },
    ];
    const foot = Object.fromEntries(gstColumns.slice(1).map((c) => [c.key, money(totals[c.key as keyof typeof totals])]));
    return {
      ok: true,
      data: {
        total: none ? 0 : rows.length, page: 1, pageCount: 1, basis, note,
        strip: [
          { label: "Sales value (₹)", value: money(totals.outTaxable) }, { label: "Bills of supply", value: money(totals.billOfSupplyValue) },
          { label: "Purchase value", value: money(totals.inTaxable) }, { label: "Net payable", value: money(totals.netPayable) },
        ],
        table: (mode, empty) =>
          none && mode === "screen" ? (
            <div className="rounded-lg border bg-card">{empty}</div>
          ) : (
            <ReportTable
              print={mode === "print"}
              columns={mode === "print" ? columns.slice(0, -1) : columns}
              rows={rows}
              getKey={(r) => r.month}
              groups={mode === "print" ? GST_GROUPS.slice(0, -1) : GST_GROUPS}
              foot={{ month: "Total", ...foot }}
            />
          ),
      },
    };
  },
};

// ---------- ageing and statement ----------

function ageing(id: "receivables" | "payables"): Def {
  const rec = id === "receivables";
  return {
    id, title: rec ? "Receivables" : "Payables", landscape: true,
    caption: (c) => `As of ${dateText(c.today)}. Buckets count days from the ${rec ? "invoice" : "bill"} date.`,
    fields: () => ({ contact: { kind: rec ? "customer" : "supplier", selected: null } }),
    empty: { icon: ReceiptTextIcon, title: rec ? "No open invoices." : "No open bills.", description: "Money received on account is listed here when there is some." },
    run: paged<AgeingRow, AgeingTotals>({
      load: (i) => (rec ? receivablesAgeingAction(i) : payablesAgeingAction(i)),
      key: (r) => r.contactId,
      href: (r) => r.statementHref,
      columns: () => [
        { key: "contact", header: "Contact", primary: true, cell: (r) => clip(r.contactName) },
        { key: "b0_30", header: "0 to 30 days (₹)", align: "right", cell: (r) => moneyOrDash(r.b0_30) },
        { key: "b31_60", header: "31 to 60 days", align: "right", cell: (r) => moneyOrDash(r.b31_60) },
        { key: "b61_90", header: "61 to 90 days", align: "right", cell: (r) => moneyOrDash(r.b61_90) },
        { key: "b90plus", header: "Over 90 days", align: "right", cell: (r) => moneyOrDash(r.b90plus) },
        { key: "open", header: "Open", align: "right", cell: (r) => <span className="font-medium">{money(r.open)}</span> },
        { key: "onAccount", header: "On account", align: "right", cell: (r) => moneyOrDash(r.onAccount) },
        { key: "net", header: "Net", align: "right", cell: (r) => <span className="font-medium">{money(r.net)}</span> },
      ],
      strip: (t) => [
        { label: "0 to 30 days (₹)", value: money(t.b0_30) }, { label: "31 to 60 days", value: money(t.b31_60) }, { label: "61 to 90 days", value: money(t.b61_90) },
        { label: "Over 90 days", value: money(t.b90plus) }, { label: "Open", value: money(t.open) }, { label: "On account", value: money(t.onAccount) }, { label: "Net", value: money(t.net) },
      ],
      foot: (t) => ({ contact: "Total", b0_30: money(t.b0_30), b31_60: money(t.b31_60), b61_90: money(t.b61_90), b90plus: money(t.b90plus), open: money(t.open), onAccount: money(t.onAccount), net: money(t.net) }),
      after: () => <p className="mt-2 text-xs text-muted-foreground">Click a contact to see its statement.</p>,
    }),
  };
}

const TYPE_WORD: Record<StatementRow["type"], string> = { OPENING: "", INVOICE: "Invoice", BILL: "Bill", RECEIPT: "Receipt", PAYMENT: "Payment" };
const balanceText = (t: string) => (t.startsWith("-") ? <>{money(t.slice(1))} <span className="font-normal text-muted-foreground">on account</span></> : money(t));

const statement: Def = {
  id: "statement", title: "Statement", landscape: false,
  caption: () => "",
  fields: (c) => ({ range: { from: c.fy, to: c.today }, side: c.contact?.type === "BOTH" }),
  empty: { icon: FileTextIcon, title: "No entries in this period." },
  run: paged<StatementRow, StatementTotals, Statement>({
    load: (i) => statementAction(i),
    key: (r) => `${r.type}-${r.number ?? ""}-${r.date ?? ""}-${r.balance}-${r.debit}-${r.credit}`,
    href: (r) => r.href,
    columns: () => [
      {
        key: "doc", header: "Document", primary: true,
        cell: (r) => (r.type === "OPENING" ? <span className="font-normal text-muted-foreground">Opening balance</span> : two(r.number, r.date ? dateText(r.date) : "")),
      },
      { key: "type", header: "Type", cell: (r) => <span className="text-muted-foreground">{TYPE_WORD[r.type]}</span> },
      { key: "ref", header: "Reference", cell: (r) => r.ref },
      { key: "debit", header: "Debit (₹)", align: "right", cell: (r) => (r.type === "OPENING" ? "" : moneyOrDash(r.debit)) },
      { key: "credit", header: "Credit (₹)", align: "right", cell: (r) => (r.type === "OPENING" ? "" : moneyOrDash(r.credit)) },
      { key: "balance", header: "Balance (₹)", align: "right", cell: (r) => <span className="font-medium">{balanceText(r.balance)}</span> },
    ],
    strip: (t) => [
      { label: "Opening", value: balanceText(t.opening) }, { label: "Debit", value: money(t.debit) }, { label: "Credit", value: money(t.credit) },
      { label: "Closing balance", value: balanceText(t.closing) },
    ],
    foot: (t) => ({ doc: "Closing", debit: money(t.debit), credit: money(t.credit), balance: balanceText(t.closing) }),
    after: (rows) => (rows.every((r) => r.type === "OPENING") ? <p className="mt-2 text-sm text-muted-foreground">No entries in this period.</p> : null),
    heading: (d) => ({ title: d.contact.name, caption: d.side === "RECEIVABLE" ? "Customer" : "Supplier" }),
  }),
};

// ---------- stock and production ----------

const item = (name: string, sku: string) => two(name, sku);

const stockValuation: Def = {
  id: "stock-valuation", title: "Stock valuation", landscape: false,
  caption: () => "Stock on hand, what moved, and what is below its reorder level.",
  fields: () => ({ search: true, valuation: true }),
  empty: { icon: WarehouseIcon, title: "No stock on hand.", description: "Add opening stock to see its value.", action: { label: "Add opening stock", href: "/stock/opening" } },
  run: paged<ValuationRow, { count: number; value: string }>({
    load: (i) => stockValuationAction(i),
    key: (r) => r.itemId,
    href: (r) => r.href,
    columns: () => [
      { key: "item", header: "Item", primary: true, cell: (r) => item(r.name, r.sku) },
      { key: "type", header: "Type", hideOnMobile: true, cell: (r) => r.kindName },
      { key: "unit", header: "Unit", cell: (r) => r.unit },
      { key: "onHand", header: "On hand", align: "right", cell: (r) => qty(r.onHand) },
      { key: "cost", header: "Cost price (₹)", align: "right", cell: (r) => (r.noCost ? <span className="text-muted-foreground">No cost set</span> : money(r.costPrice)) },
      { key: "value", header: "Value (₹)", align: "right", cell: (r) => (r.noCost ? "" : <span className="font-medium">{money(r.value)}</span>) },
    ],
    strip: (t) => [{ label: "Items", value: t.count }, { label: "Value (₹) at current cost", value: money(t.value) }],
    foot: (t) => ({ item: "Total", unit: `${t.count} items`, value: money(t.value) }),
  }),
};

const stockMovement: Def = {
  id: "stock-movement", title: "Stock movement", landscape: true,
  caption: () => "Stock on hand, what moved, and what is below its reorder level.",
  fields: (c) => ({ range: { from: c.fy, to: c.today }, search: true }),
  empty: { icon: WarehouseIcon, title: "No stock moved in this period.", description: "Try a wider range." },
  run: paged<MovementRow, { count: number }>({
    load: (i) => stockMovementAction(i),
    key: (r) => r.itemId,
    href: (r) => r.href,
    columns: () => [
      { key: "item", header: "Item", primary: true, cell: (r) => item(r.name, r.sku) },
      { key: "unit", header: "Unit", cell: (r) => r.unit },
      { key: "opening", header: "Opening", align: "right", cell: (r) => qty(r.opening) },
      { key: "in", header: "In", align: "right", cell: (r) => qty(r.in) },
      { key: "out", header: "Out", align: "right", cell: (r) => qty(r.out) },
      { key: "closing", header: "Closing", align: "right", cell: (r) => <span className="font-medium">{qty(r.closing)}</span> },
    ],
    strip: (t) => [{ label: "Items", value: t.count }],
    stripNote: "Totals are not added across items, because units differ.",
    foot: (t) => ({ item: "Total", unit: `${t.count} items` }),
  }),
};

const lowStock: Def = {
  id: "low-stock", title: "Low stock", landscape: false,
  caption: () => "Stock on hand, what moved, and what is below its reorder level.",
  fields: () => ({ search: true }),
  empty: { icon: WarehouseIcon, title: "Nothing is below its reorder level." },
  run: paged<LowStockRow, { count: number }>({
    load: (i) => lowStockAction(i),
    key: (r) => r.itemId,
    href: (r) => r.href,
    columns: () => [
      { key: "item", header: "Item", primary: true, cell: (r) => item(r.name, r.sku) },
      { key: "unit", header: "Unit", cell: (r) => r.unit },
      { key: "onHand", header: "On hand", align: "right", cell: (r) => qty(r.onHand) },
      { key: "reorder", header: "Reorder level", align: "right", cell: (r) => qty(r.reorderLevel) },
      { key: "short", header: "Short by", align: "right", cell: (r) => <span className="font-medium text-warning">{qty(r.shortBy)}</span> },
    ],
    strip: (t) => [{ label: "Items at or below reorder level", value: t.count }],
    foot: (t) => ({ item: "Total", unit: `${t.count} items` }),
  }),
};

const production: Def = {
  id: "production", title: "Production output", landscape: false,
  caption: () => "What was made, by recipe.",
  fields: (c) => ({ range: { from: c.fy, to: c.today } }),
  empty: { icon: FactoryIcon, title: "No production completed in this period.", description: "Try a wider range." },
  run: paged<ProductionRow, { orders: number; componentCost: string }>({
    load: (i) => productionOutputAction(i),
    key: (r) => r.recipeId,
    href: (r) => r.href,
    columns: () => [
      { key: "item", header: "Item made", primary: true, cell: (r) => clip(r.outputItemName) },
      { key: "orders", header: "Orders", align: "right", cell: (r) => r.orders },
      { key: "qty", header: "Quantity made", align: "right", cell: (r) => qty(r.quantity, r.unit) },
      { key: "cost", header: "Parts cost (₹)", align: "right", cell: (r) => money(r.componentCost) },
    ],
    strip: (t) => [{ label: "Orders", value: t.orders }, { label: "Parts cost (₹)", value: money(t.componentCost) }],
    foot: (t) => ({ item: "Total", orders: t.orders, cost: money(t.componentCost) }),
  }),
};

export const DEFS: Record<ReportId, Def> = {
  "sales-register": salesRegister, "purchase-register": purchaseRegister, "gst-summary": gstSummary, receivables: ageing("receivables"), payables: ageing("payables"),
  statement, "stock-valuation": stockValuation, "stock-movement": stockMovement, "low-stock": lowStock, production,
};

