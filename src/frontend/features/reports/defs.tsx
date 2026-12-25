import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import { cn } from "cn";
import { BarChart3Icon, FactoryIcon, FileTextIcon, ReceiptTextIcon, WarehouseIcon } from "lucide-react";
import {
  gstSummaryAction, lowStockAction, payablesAgeingAction, productionOutputAction, purchaseRegisterAction, receivablesAgeingAction,
  salesRegisterAction, statementAction, stockMovementAction, stockValuationAction,
} from "@/backend/modules/reports/actions";
import { counted } from "@/backend/modules/reports/schema";
import type {
  AgeingChart, AgeingRow, AgeingTotals, ByMonth, GstMonth, LowStockRow, MovementChart, MovementRow, Page, ProductionChart, ProductionRow, PurchaseChart,
  PurchaseRow, PurchaseTotals, ReportId, ReportResult, SalesChart, SalesRow, SalesTotals, Statement, StatementRow, StatementTotals, TopContact,
  ValuationChart, ValuationRow,
} from "@/backend/modules/reports/schema";
import { Badge } from "@/frontend/components/ui/badge";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";
import type { FilterFields } from "./ReportFilters";
import { dateText, isZero, money, moneyOrDash, monthDates, monthText, qty } from "./format";
import { ReportTable, type Detail } from "./view";
import { ReportChart } from "./Charts";
import { formatMoney } from "@/frontend/features/items/format";
import { whatsappLink } from "@/frontend/features/print/text";
import { WhatsAppShare } from "@/frontend/features/print/WhatsAppShare";
import { StockMeter } from "@/frontend/components/moppo/stock-meter";
import { fullMoney } from "./chart-format";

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
  /** Beside Export and Print. */
  action?: ReactNode;
  /** Under the table, above the basis line. */
  after?: ReactNode;
  /** Above the totals strip: the report's charts, on screen only. */
  chart?: ReactNode;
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

const TIGHT = "[&_td]:px-1.5 [&_th]:px-1.5 [&_td]:text-[13px] [&_th]:text-xs [&_th]:whitespace-normal";

/** Paged reports differ in their columns, their totals and nothing else. */
function paged<R, T, D extends Page<R, T> = Page<R, T>>(o: {
  load: (input: Record<string, unknown>) => Promise<ReportResult<D>>;
  chart?: (d: D, input: Record<string, unknown>, c: Ctx) => ReactNode;
  columns: (rows: R[], c: Ctx) => RecordColumn<R>[];
  key: (r: R) => string;
  href?: (r: R) => string | null;
  strip: (t: T) => Detail[];
  stripNote?: string;
  foot?: (t: T, total: number) => Record<string, ReactNode>;
  after?: (rows: R[]) => ReactNode;
  heading?: (d: D, c: Ctx) => { title: string; caption: string };
  action?: (d: D, input: Record<string, unknown>, c: Ctx) => ReactNode;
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
        strip: o.strip(d.totals), stripNote: o.stripNote, heading: o.heading?.(d, c), action: o.action?.(d, input, c), after: o.after?.(rows), chart: o.chart?.(d, input, c),
        table: (mode, empty) => {
          const columns = o.columns(rows, c);
          return mode === "print" ? (
            <ReportTable print columns={columns} rows={rows} getKey={o.key} foot={o.foot?.(d.totals, d.total)} />
          ) : (
            // Tighter cells, so the Total column stays on screen at 1280.
            <div className={TIGHT}>
              <RecordTable columns={columns} rows={rows} getKey={o.key} rowHref={o.href} empty={empty} />
            </div>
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

type SalesPage = Page<SalesRow, SalesTotals> & { chart: SalesChart };
type PurchasePage = Page<PurchaseRow, PurchaseTotals> & { chart: PurchaseChart };
type AgeingPage = Page<AgeingRow, AgeingTotals> & { chart: AgeingChart };
type ValuationPage = Page<ValuationRow, { count: number; value: string }> & { chart: ValuationChart };
type MovementPage = Page<MovementRow, { count: number }> & { chart: MovementChart };
type ProductionPage = Page<ProductionRow, { orders: number; componentCost: string }> & { chart: ProductionChart };

/** The period a chart's headline names: the filter's dates, or the defaults the service uses. */
const span = (input: Record<string, unknown>, c: Ctx) => ({ from: String(input.from ?? c.fy), to: String(input.to ?? c.today) });
const linkTo = (path: string, contactId: string, r: { from: string; to: string }) => `/reports/${path}?contact=${contactId}&from=${r.from}&to=${r.to}`;

const REGISTER_WORDS = {
  "sales-register": { month: "Sales by month", top: "Top customers by sales", noun: "customers", amount: "Sales (₹)" },
  "purchase-register": { month: "Bills by month", top: "Top suppliers by bills", noun: "suppliers", amount: "Bills (₹)" },
} as const;

function registerCharts(
  page: "sales-register" | "purchase-register",
  c: { byMonth: ByMonth; top: TopContact[]; count: number },
  r: { from: string; to: string },
  today: string,
): ReactNode {
  if (!c.byMonth.length) return null;
  const w = REGISTER_WORDS[page];
  const peak = c.byMonth.reduce((a, b) => (Number(b.total) > Number(a.total) ? b : a));
  const period = `${dateText(r.from)} to ${dateText(r.to)}`;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <ReportChart
        title={w.month}
        label={`${w.month}, ${period}: highest ${monthText(peak.month)}, ${fullMoney(Number(peak.total))}`}
        rows={c.byMonth.map((m) => ({ label: monthText(m.month), values: [Number(m.total)], soFar: m.month === today.slice(0, 7) }))}
        line
        dots
        series={[w.amount]}
        format="money"
      />
      <ReportChart
        title={w.top}
        label={`${w.top}, ${period}`}
        rows={c.top.map((t) => ({ label: t.name, values: [Number(t.total)], href: linkTo(page, t.contactId, r) }))}
        series={[w.amount]}
        meaning="customers"
        horizontal
        format="money"
        note={c.count > c.top.length ? `Top ${c.top.length} of ${c.count} ${w.noun}.` : undefined}
      />
    </div>
  );
}

const salesRegister: Def = {
  id: "sales-register", title: "Sales register", landscape: true,
  caption: () => "Invoices issued, with tax.",
  fields: (c) => ({ range: { from: c.fy, to: c.today }, contact: { kind: "customer", selected: null }, cancelled: true }),
  empty: { icon: ReceiptTextIcon, title: "No invoices in this period.", description: "Try a wider range." },
  run: paged<SalesRow, SalesTotals, SalesPage>({
    load: (i) => salesRegisterAction(i),
    chart: (d, input, c) => registerCharts("sales-register", { byMonth: d.chart.byMonth, top: d.chart.topCustomers, count: d.chart.customerCount }, span(input, c), c.today),
    key: (r) => r.saleId,
    href: (r) => r.href,
    columns: (rows) => [
      { key: "number", header: "Invoice", primary: true, cell: (r) => two(r.number, dateText(r.date), r.status === "CANCELLED") },
      { key: "buyer", header: "Customer", cell: (r) => muted(r.status === "CANCELLED", <TextLink href={`/contacts/${r.contactId}`}>{clip(r.buyerName)}</TextLink>) },
      ...moneyColumns<SalesRow>(),
      totalColumn<SalesRow>(),
      ...cancelledChip(rows),
    ],
    strip: (t) => [
      { label: "Count", value: t.count }, { label: "Taxable value (₹)", value: money(t.taxable) }, { label: "CGST", value: money(t.cgst) },
      { label: "SGST", value: money(t.sgst) }, { label: "IGST", value: money(t.igst) }, { label: "Total", value: money(t.total) },
    ],
    foot: (t) => ({ number: "Total", buyer: counted(t.count, "invoice"), taxable: money(t.taxable), cgst: money(t.cgst), sgst: money(t.sgst), igst: money(t.igst), total: money(t.total) }),
  }),
};

const purchaseRegister: Def = {
  id: "purchase-register", title: "Purchase register", landscape: true,
  caption: () => "Bills received, with tax.",
  fields: (c) => ({ range: { from: c.fy, to: c.today }, contact: { kind: "supplier", selected: null }, cancelled: true }),
  empty: { icon: ReceiptTextIcon, title: "No bills in this period.", description: "Try a wider range." },
  run: paged<PurchaseRow, PurchaseTotals, PurchasePage>({
    load: (i) => purchaseRegisterAction(i),
    chart: (d, input, c) => registerCharts("purchase-register", { byMonth: d.chart.byMonth, top: d.chart.topSuppliers, count: d.chart.supplierCount }, span(input, c), c.today),
    key: (r) => r.purchaseId,
    href: (r) => r.href,
    columns: (rows) => [
      { key: "number", header: "Bill", primary: true, cell: (r) => two(r.number, dateText(r.date), r.status === "CANCELLED") },
      { key: "billNo", header: "Bill no.", cell: (r) => muted(r.status === "CANCELLED", r.billNo) },
      { key: "supplier", header: "Supplier", cell: (r) => muted(r.status === "CANCELLED", <TextLink href={`/contacts/${r.supplierId}`}>{clip(r.supplierName)}</TextLink>) },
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
      number: "Total", supplier: counted(t.count, "bill"), taxable: money(t.taxable), cgst: money(t.cgst), sgst: money(t.sgst), igst: money(t.igst), roundOff: money(t.roundOff), total: money(t.total),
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
  run: async (input, _all, c) => {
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
            <span className="flex flex-col whitespace-nowrap">
              <Link className="text-primary hover:underline" href={`/reports/sales-register?${q}`}>Sales</Link>
              <Link className="text-primary hover:underline" href={`/reports/purchase-register?${q}`}>Purchases</Link>
            </span>
          );
        },
      },
    ];
    const foot = Object.fromEntries(gstColumns.slice(1).map((c) => [c.key, money(totals[c.key as keyof typeof totals])]));
    // On screen an all-zero "Not claimable" block is left out, so input tax fits at 1280. Print and CSV keep it.
    const noNc = [totals.ncCgst, totals.ncSgst, totals.ncIgst].every(isZero);
    const screenColumns = noNc ? columns.filter((col) => !col.key.startsWith("nc")) : columns;
    const screenGroups = noNc ? GST_GROUPS.filter((g) => g.label !== "Not claimable") : GST_GROUPS;
    const r = span(input, c);
    const chart = rows.length ? (
      <ReportChart
        title="Tax collected and claimable by month"
        label={`Tax collected and claimable by month, ${dateText(r.from)} to ${dateText(r.to)}`}
        rows={rows.map((m) => ({ label: monthText(m.month), values: [Number(m.outTax), Number(m.inTaxClaimable)] }))}
        series={["Output tax", "Input tax, claimable"]}
        format="money"
      />
    ) : null;
    return {
      ok: true,
      data: {
        total: none ? 0 : rows.length, page: 1, pageCount: 1, basis, note,
        chart,
        strip: [
          { label: "Sales value (₹)", value: money(totals.outTaxable) }, { label: "Bills of supply", value: money(totals.billOfSupplyValue) },
          { label: "Purchase value", value: money(totals.inTaxable) }, { label: "Net payable", value: money(totals.netPayable) },
        ],
        table: (mode, empty) =>
          none && mode === "screen" ? (
            <div className="rounded-lg border bg-card">{empty}</div>
          ) : (
            <div className={mode === "print" ? undefined : TIGHT}>
              <ReportTable
                print={mode === "print"}
                columns={mode === "print" ? columns.slice(0, -1) : screenColumns}
                rows={rows}
                getKey={(r) => r.month}
                groups={mode === "print" ? GST_GROUPS.slice(0, -1) : screenGroups}
                foot={{ month: "Total", ...foot }}
              />
            </div>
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
    caption: (c) => `As of ${dateText(c.today)}. Age counts days from the ${rec ? "invoice" : "bill"} date.`,
    fields: () => ({ contact: { kind: rec ? "customer" : "supplier", selected: null } }),
    empty: { icon: ReceiptTextIcon, title: rec ? "No open invoices." : "No open bills.", description: "Money received on account is listed here when there is some." },
    run: paged<AgeingRow, AgeingTotals, AgeingPage>({
      load: (i) => (rec ? receivablesAgeingAction(i) : payablesAgeingAction(i)),
      chart: (d) => {
        const b = d.chart.buckets;
        const top = d.chart.topContacts;
        const debtors = rec ? "Biggest debtors" : "Biggest creditors";
        return (
          <div className="grid gap-4 md:grid-cols-2">
            <ReportChart
              title="Open amount by age"
              label="Open amount by age"
              rows={[
                { label: "0 to 30 days", values: [Number(b.b0_30)] },
                { label: "31 to 60 days", values: [Number(b.b31_60)] },
                { label: "61 to 90 days", values: [Number(b.b61_90)] },
                { label: "Over 90 days", values: [Number(b.b90plus)] },
              ]}
              series={["Open (₹)"]}
              format="money"
            />
            <ReportChart
              title={debtors}
              label={`${debtors}`}
              rows={top.map((t) => ({ label: t.contactName, values: [Number(t.open)], href: t.statementHref }))}
              series={["Open (₹)"]}
              meaning="customers"
              horizontal
              format="money"
            />
          </div>
        );
      },
      key: (r) => r.contactId,
      href: (r) => r.statementHref,
      columns: () => [
        { key: "contact", header: rec ? "Customer" : "Supplier", primary: true, cell: (r) => clip(r.contactName) },
        { key: "b0_30", header: "0 to 30 days (₹)", align: "right", cell: (r) => moneyOrDash(r.b0_30) },
        { key: "b31_60", header: "31 to 60 days", align: "right", cell: (r) => moneyOrDash(r.b31_60) },
        { key: "b61_90", header: "61 to 90 days", align: "right", cell: (r) => moneyOrDash(r.b61_90) },
        { key: "b90plus", header: "Over 90 days", align: "right", cell: (r) => moneyOrDash(r.b90plus) },
        { key: "open", header: "Open", align: "right", cell: (r) => <span className="font-medium">{money(r.open)}</span> },
        { key: "onAccount", header: "Not yet matched", align: "right", cell: (r) => moneyOrDash(r.onAccount) },
        { key: "net", header: "Net due", align: "right", cell: (r) => <span className="font-medium">{money(r.net)}</span> },
      ],
      strip: (t) => [
        { label: "0 to 30 days (₹)", value: money(t.b0_30) }, { label: "31 to 60 days", value: money(t.b31_60) }, { label: "61 to 90 days", value: money(t.b61_90) },
        { label: "Over 90 days", value: money(t.b90plus) }, { label: "Open", value: money(t.open) }, { label: "Not yet matched", value: money(t.onAccount) }, { label: "Net due", value: money(t.net) },
      ],
      foot: (t) => ({ contact: "Total", b0_30: money(t.b0_30), b31_60: money(t.b31_60), b61_90: money(t.b61_90), b90plus: money(t.b90plus), open: money(t.open), onAccount: money(t.onAccount), net: money(t.net) }),
      after: () => <p className="mt-2 text-xs text-muted-foreground">Click a contact to see its statement.</p>,
    }),
  };
}

const TYPE_WORD: Record<StatementRow["type"], string> = { OPENING: "", INVOICE: "Invoice", BILL: "Bill", RECEIPT: "Receipt", PAYMENT: "Payment", CREDIT_NOTE: "Credit note", DEBIT_NOTE: "Debit note", SUPPLIER_RETURN: "Supplier return", OLD_BILL: "Old balance", REFUND: "Refund", SET_OFF: "Set off" };
const balanceText = (t: string) => (t.startsWith("-") ? <>{money(t.slice(1))} <span className="font-normal text-muted-foreground">not yet matched</span></> : money(t));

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
    action: (d, input, c) => {
      const to = typeof input.to === "string" && input.to ? input.to : c.today;
      const due = d.totals.closing.startsWith("-") ? "0" : d.totals.closing;
      const href = whatsappLink(d.contact.phone, `Hello ${d.contact.name}, your statement up to ${dateText(to)}. Balance due ${formatMoney(due)}.`);
      return href && <WhatsAppShare href={href} />;
    },
  }),
};

// ---------- stock and production ----------

const item = (name: string, sku: string) => two(name, sku);

const stockValuation: Def = {
  id: "stock-valuation", title: "Stock valuation", landscape: false,
  caption: () => "Stock on hand, what moved, and what is below its reorder level.",
  fields: () => ({ search: true, valuation: true }),
  empty: { icon: WarehouseIcon, title: "No stock on hand.", description: "Add opening stock to see its value.", action: { label: "Add opening stock", href: "/stock/opening" } },
  run: paged<ValuationRow, { count: number; value: string }, ValuationPage>({
    load: (i) => stockValuationAction(i),
    chart: (d) => {
      const c = d.chart;
      return (
        <ReportChart
          title="Stock value by type"
          label={`Stock value by type, ${c.byKind.length} types, total ${fullMoney(Number(d.totals.value))}`}
          rows={c.byKind.map((k) => ({ label: k.kindName, values: [Number(k.value)], href: k.kindId ? `/reports/stock?tab=valuation&kind=${k.kindId}` : undefined }))}
          series={["Value (₹)"]}
          meaning="stock"
          horizontal
          format="money"
          note={c.noCostCount > 0 ? `Items with no cost set count as ₹0 (${counted(c.noCostCount, "item")}).` : undefined}
        />
      );
    },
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
    foot: (t) => ({ item: "Total", unit: counted(t.count, "item"), value: money(t.value) }),
  }),
};

const stockMovement: Def = {
  id: "stock-movement", title: "Stock movement", landscape: true,
  caption: () => "Stock on hand, what moved, and what is below its reorder level.",
  fields: (c) => ({ range: { from: c.fy, to: c.today }, search: true, item: { kind: "stock", selected: null } }),
  empty: { icon: WarehouseIcon, title: "No stock moved in this period.", description: "Try a wider range." },
  run: paged<MovementRow, { count: number }, MovementPage>({
    load: (i) => stockMovementAction(i),
    chart: (d, _input, c) => {
      const series = d.chart.series;
      return (
        <ReportChart
          title="Stock in hand at month end"
          label={series ? `Stock in hand at month end, in ${series.unit}` : "Stock in hand at month end"}
          rows={series ? series.points.map((p) => ({ label: monthText(p.month), values: [Number(p.closing)], soFar: p.month === c.today.slice(0, 7) })) : []}
          series={["In hand"]}
          line
          meaning="stock"
          format="qty"
          unit={series?.unit}
          empty="Pick one item to see its movement over time. Totals are not added across units."
        />
      );
    },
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
    foot: (t) => ({ item: "Total", unit: counted(t.count, "item") }),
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
      { key: "onHand", header: "On hand", align: "right", cell: (r) => <>{qty(r.onHand)}<StockMeter onHand={r.onHand} reorderLevel={r.reorderLevel} /></> },
      { key: "reorder", header: "Reorder level", align: "right", cell: (r) => qty(r.reorderLevel) },
      { key: "short", header: "Short by", align: "right", cell: (r) => <span className="font-medium text-warning">{qty(r.shortBy)}</span> },
    ],
    strip: (t) => [{ label: "Items at or below reorder level", value: t.count }],
    foot: (t) => ({ item: "Total", unit: counted(t.count, "item") }),
  }),
};

const production: Def = {
  id: "production", title: "Production output", landscape: false,
  caption: () => "What was made, by recipe.",
  fields: (c) => ({ range: { from: c.fy, to: c.today }, item: { kind: "producible", selected: null } }),
  empty: { icon: FactoryIcon, title: "No production completed in this period.", description: "Try a wider range." },
  run: paged<ProductionRow, { orders: number; componentCost: string }, ProductionPage>({
    load: (i) => productionOutputAction(i),
    chart: (d) => {
      const months = d.chart.byMonth;
      const byQty = months.some((m) => m.quantity !== null);
      return (
        <ReportChart
          title={byQty ? "Quantity made by month" : "Orders by month"}
          label={byQty ? `Quantity made by month, in ${d.rows[0]?.unit ?? "units"}` : "Orders by month"}
          rows={months.map((m) => ({ label: monthText(m.month), values: [byQty ? Number(m.quantity ?? 0) : m.orders] }))}
          series={[byQty ? "Quantity made" : "Orders"]}
          meaning="stock"
          format={byQty ? "qty" : "count"}
          unit={d.rows[0]?.unit}
        />
      );
    },
    key: (r) => r.recipeId,
    href: (r) => r.href,
    columns: () => [
      { key: "item", header: "Item made", primary: true, cell: (r) => clip(r.outputItemName) },
      { key: "orders", header: "Orders", align: "right", cell: (r) => r.orders },
      { key: "qty", header: "Good", align: "right", cell: (r) => qty(r.quantity, r.unit) },
      { key: "rejected", header: "Rejected", align: "right", cell: (r) => qty(r.rejected, r.unit) },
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

