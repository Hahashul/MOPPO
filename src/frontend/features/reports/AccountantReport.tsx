import type { ReactNode } from "react";
import { FileSpreadsheetIcon } from "lucide-react";
import { gstReturnAction } from "@/backend/modules/reports/actions";
import type { GstB2cRow, GstDoc, GstDocumentRow, GstHsnRow, GstInvoiceRow, GstPart, GstReturn } from "@/backend/modules/reports/schema";
import { Alert, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import type { RecordColumn } from "@/frontend/components/moppo/record-table";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { ReportActions } from "./ReportActions";
import { dateText, money, monthText, qty } from "./format";
import { ReportNotice, ReportTable } from "./view";

const DOC: Record<GstDoc, string> = { INVOICE: "Invoice", SALE_CREDIT: "Credit note", SALE_DEBIT: "Debit note" };
const SECTION = { B2B: "B2B", B2C: "B2C", BOS: "Bill of supply" } as const;

type Money = GstReturn["split"]["total"];
const amounts = <R extends Money>(): RecordColumn<R>[] =>
  (
    [["taxable", "Taxable value"], ["cgst", "CGST"], ["sgst", "SGST"], ["igst", "IGST"], ["total", "Total"]] as const
  ).map(([key, header]) => ({ key, header, align: "right" as const, cell: (r: R) => money(r[key]) }));

const state = (r: { stateCode: string | null; stateName: string | null }) => r.stateName ?? r.stateCode;

type SplitRow = Money & { part: string };

const invoiceColumns: RecordColumn<GstInvoiceRow>[] = [
  { key: "number", header: "Number", primary: true, cell: (r) => <TextLink href={r.href}>{r.number}</TextLink> },
  { key: "date", header: "Date", cell: (r) => <span className="whitespace-nowrap">{dateText(r.date)}</span> },
  { key: "doc", header: "Document", cell: (r) => (r.originalNumber ? `${DOC[r.doc]} on ${r.originalNumber}` : DOC[r.doc]) },
  { key: "buyer", header: "Buyer", cell: (r) => r.buyerName },
  { key: "gstin", header: "GSTIN", cell: (r) => r.gstin },
  { key: "state", header: "State", cell: state },
  { key: "rate", header: "Rate", align: "right", cell: (r) => `${Number(r.rate)}%` },
  ...amounts<GstInvoiceRow>(),
];

const b2cColumns: RecordColumn<GstB2cRow>[] = [
  { key: "state", header: "State", primary: true, cell: state },
  { key: "supply", header: "Supply", cell: (r) => (r.supplyType === "INTRA" ? "Within state" : "Inter-state") },
  { key: "rate", header: "Rate", align: "right", cell: (r) => `${Number(r.rate)}%` },
  ...amounts<GstB2cRow>(),
];

const hsnColumns: RecordColumn<GstHsnRow>[] = [
  {
    key: "hsn", header: "HSN", primary: true,
    cell: (r) => (
      <>
        {r.hsn ?? "No HSN"}
        {r.fromItem && <span className="block text-xs text-muted-foreground">from the item</span>}
      </>
    ),
  },
  { key: "section", header: "Part", cell: (r) => SECTION[r.section] },
  { key: "unit", header: "Unit", cell: (r) => r.unitCode },
  { key: "rate", header: "Rate", align: "right", cell: (r) => `${Number(r.rate)}%` },
  { key: "quantity", header: "Quantity", align: "right", cell: (r) => qty(r.quantity) },
  ...amounts<GstHsnRow>(),
];

const documentColumns: RecordColumn<GstDocumentRow>[] = [
  { key: "type", header: "Document", primary: true, cell: (r) => DOC[r.type] },
  { key: "series", header: "Series", cell: (r) => r.series },
  { key: "first", header: "First", cell: (r) => r.first },
  { key: "last", header: "Last", cell: (r) => r.last },
  { key: "total", header: "Total", align: "right", cell: (r) => r.total },
  { key: "cancelled", header: "Cancelled", align: "right", cell: (r) => r.cancelled },
  { key: "net", header: "Net issued", align: "right", cell: (r) => r.net },
  {
    key: "otherMonths", header: "Note",
    cell: (r) => (r.otherMonths > 0 ? `${r.otherMonths} ${r.otherMonths === 1 ? "number" : "numbers"} in between dated in another month` : ""),
  },
];

function Section({ title, part, month, rows, children }: { title: string; part?: GstPart; month: string; rows: number; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-medium">{title}</h2>
        {part && <ReportActions report={part} query={`month=${month}`} disabled={rows === 0} print={false} />}
      </div>
      {rows === 0 ? <p className="text-sm text-muted-foreground">Nothing in this month.</p> : children}
    </section>
  );
}

/** One month of GST figures for the accountant, each part with its CSV. */
export async function AccountantReport({ month, thisMonth }: { month?: string; thisMonth: string }) {
  const res = await gstReturnAction(month ? { month } : {});
  const header = <PageHeader title="For your accountant" caption="One month of GST details, ready to download." />;
  if (!res.ok && res.error.code === "FORBIDDEN") {
    return (
      <div className="space-y-6">
        {header}
        <ReportNotice code="FORBIDDEN" backHref="/reports" backLabel="Back to Reports" />
      </div>
    );
  }
  const shown = res.ok ? res.data.month : month;
  const picker = (
    // A plain GET form: the month lives in the address.
    <form key={shown} className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <Label htmlFor="month">Month</Label>
        <Input id="month" name="month" type="month" defaultValue={shown} max={thisMonth} required className="h-9 w-48" />
      </div>
      <Button type="submit" variant="outline">
        Show
      </Button>
    </form>
  );
  if (!res.ok) {
    return (
      <div className="space-y-6">
        {header}
        {picker}
        {res.error.code === "INVALID" ? <p className="text-sm text-muted-foreground">{res.error.message}</p> : <ReportNotice code={res.error.code} backHref="/reports" backLabel="Back to Reports" />}
      </div>
    );
  }
  const r = res.data;
  const split: SplitRow[] = [
    { part: "Registered buyers (B2B)", ...r.split.b2b },
    { part: "Unregistered, large invoices", ...r.split.b2cLarge },
    { part: "Unregistered, other", ...r.split.b2cSmall },
    { part: "Bill of supply", ...r.split.billOfSupply },
  ];
  const empty = r.invoices.length + r.b2c.length + r.hsn.length + r.documents.length === 0;

  return (
    <div className="space-y-6">
      {header}
      {picker}
      {r.open && (
        <Alert>
          <AlertTitle>This month is still open and can change.</AlertTitle>
        </Alert>
      )}
      {r.returnsWaiting > 0 && (
        <p className="text-sm text-muted-foreground">
          {r.returnsWaiting === 1 ? "1 supplier return is" : `${r.returnsWaiting} supplier returns are`} not counted until the supplier&apos;s credit note arrives.
        </p>
      )}
      {r.needsFixing.length > 0 && (
        <section aria-label="Needs fixing" className="space-y-2 rounded-lg border bg-card p-4">
          <h2 className="text-[15px] font-medium">Needs fixing</h2>
          <ul className="space-y-1 text-sm">
            {r.needsFixing.map((f) => (
              <li key={`${f.href}-${f.itemHref}`}>
                <TextLink href={f.itemHref}>{f.itemName}</TextLink>
                {" on "}
                <TextLink href={f.href}>{f.number}</TextLink>
                {": "}
                {[f.noHsn && `no HSN code of ${r.digits} digits`, f.noUnit && "no GST unit code"].filter(Boolean).join(", ")}
              </li>
            ))}
          </ul>
        </section>
      )}
      {empty ? (
        <div className="rounded-lg border bg-card">
          <EmptyState icon={FileSpreadsheetIcon} title={`No invoices or notes in ${monthText(r.month)}.`} description="Choose another month." />
        </div>
      ) : (
        <>
          <Section title={`Summary for ${monthText(r.month)}`} month={r.month} rows={split.length}>
            <ReportTable
              columns={[{ key: "part", header: "Part", primary: true, cell: (s: SplitRow) => s.part }, ...amounts<SplitRow>()]}
              rows={split}
              getKey={(s) => s.part}
              foot={{ part: "Total", ...Object.fromEntries(amounts<Money>().map((c) => [c.key, c.cell(r.split.total)])) }}
            />
          </Section>
          <Section title="B2B and large B2C documents" part="gst-invoices" month={r.month} rows={r.invoices.length}>
            <ReportTable columns={invoiceColumns} rows={r.invoices} getKey={(x) => `${x.href}-${x.rate}`} />
          </Section>
          <Section title="Other B2C, by state and rate" part="gst-b2c" month={r.month} rows={r.b2c.length}>
            <ReportTable columns={b2cColumns} rows={r.b2c} getKey={(x) => `${x.stateCode}-${x.supplyType}-${x.rate}`} />
          </Section>
          <Section title="HSN summary" part="gst-hsn" month={r.month} rows={r.hsn.length}>
            <ReportTable columns={hsnColumns} rows={r.hsn} getKey={(x) => `${x.section}-${x.hsn}-${x.unitCode}-${x.rate}`} />
          </Section>
          <Section title="Documents issued" part="gst-documents" month={r.month} rows={r.documents.length}>
            <ReportTable columns={documentColumns} rows={r.documents} getKey={(x) => `${x.type}-${x.series}`} />
          </Section>
        </>
      )}
      <p className="text-xs text-muted-foreground">{r.basis}</p>
      <p className="text-sm text-muted-foreground">{r.note}</p>
    </div>
  );
}
