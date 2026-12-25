import { Fragment } from "react";
import Link from "next/link";
import { refuse, type SaleView, type StockCheckLine, type OverLimit } from "@/backend/modules/sales/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import type { RecordActivity } from "@/backend/database/audit";
import { INVOICE_VOCAB } from "@/frontend/features/activity/documents";
import { RecentActivity } from "@/frontend/features/activity/RecentActivity";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { EwayBillCard } from "@/frontend/features/challans/EwayBillCard";
import { ago } from "@/frontend/features/activity/RecentActivity";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay, formatDayTime, formatSigned } from "@/frontend/features/stock/format";
import { DocumentPayments } from "@/frontend/features/payments/DocumentPayments";
import { SaleButtons } from "./SaleButtons";
import { OverdueBadge } from "./OverdueBadge";
import { StatusChip } from "./StatusChip";
import { ProfileMissing, TotalsRows } from "./Totals";

const SUPPLY = { INTRA: "Same state — CGST + SGST", INTER: "Other state — IGST", NONE: "Bill of supply — no GST" };
const KIND = { SOLD: "Sold", AMENDED_BACK: "Put back by an edit", AMENDED_OUT: "Taken out by an edit", CANCELLED: "Put back by the cancel", RETURNED: "Returned, good", RETURN_CANCELLED: "Return cancelled" };
const LINK = "inline-block py-0.5 text-primary underline-offset-4 hover:underline";
// On a phone the table scrolls sideways; the line number and item stay put.
const PIN_NO = "sticky left-0 z-10 bg-card text-muted-foreground";
const PIN_ITEM = "sticky left-10 z-10 min-w-32 bg-card whitespace-normal";

function eventText(e: SaleView["history"][number]) {
  if (e.event === "CREATED") return "Draft created";
  if (e.event === "ISSUED") return e.detail ? `Issued as ${e.detail}` : "Issued";
  if (e.event === "AMENDED") return `Edited: ${e.detail}`;
  if (e.event === "CANCELLED") return `Cancelled: ${e.detail}`;
  if (e.event === "CREDIT_NOTE") return `Credit note ${e.detail} saved`;
  if (e.event === "DEBIT_NOTE") return `Debit note ${e.detail} saved`;
  if (e.event === "NOTE_CANCELLED") return `${e.detail} cancelled`;
  return "Draft discarded";
}

/** Why a cancelled invoice (or a discarded draft) is no longer live. */
function CancelledNote({ sale }: { sale: SaleView }) {
  const end = sale.history.find((e) => e.event === "CANCELLED" || e.event === "DISCARDED");
  if (!end) return null;
  const when = `on ${formatDay(end.at)}${end.by.name ? ` by ${end.by.name}` : ""}`;
  return (
    <Alert>
      <AlertDescription>
        {end.event === "DISCARDED"
          ? `Discarded ${when}. It never got a number and changed no stock.`
          : `Cancelled ${when}. Reason: ${sale.cancelReason?.replace(/\.+$/, "")}. Its stock was put back.`}
      </AlertDescription>
    </Alert>
  );
}

type Props = { sale: SaleView; shortages: StockCheckLine[]; canEditCompany: boolean; creditLimit: OverLimit | null };

export function SaleViewPage({ sale, shortages, canEditCompany, creditLimit, activity }: Props & { activity: RecordActivity[] }) {
  // Server component: rendered once per request, so the clock read is stable.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const draft = sale.status === "DRAFT";
  const discarded = sale.status === "CANCELLED" && !sale.number;
  const activeNotes = sale.notes.filter((n) => !n.cancelled).map((n) => n.number);
  const caption = [sale.buyer.name, sale.amended && `Amended on ${formatDay(sale.amended.at)}`].filter(Boolean).join(" · ");

  return (
    <div className="space-y-6">
      <RecordName name={sale.number ?? "Draft"} />
      <PageHeader
        title={sale.number ?? (discarded ? "Discarded draft" : "Draft invoice")}
        badge={
          <>
            <StatusChip status={sale.status} discarded={discarded} />
            {sale.overdue && <OverdueBadge />}
          </>
        }
        caption={caption}
        action={<SaleButtons sale={sale} shortages={shortages} creditLimit={creditLimit} />}
      />
      <CancelledNote sale={sale} />
      {sale.status !== "CANCELLED" &&
        sale.warnings.map((w) => (
          <Alert key={w}>
            <AlertDescription>{w}</AlertDescription>
          </Alert>
        ))}
      {sale.closed && (
        <Alert>
          <AlertDescription>
            {sale.closed}{" "}
            {draft
              ? "Choose a later invoice date before issuing it."
              : sale.can.correct
                ? "Use Return or correct to change this invoice."
                : "Ask an owner or admin to correct this invoice."}
          </AlertDescription>
        </Alert>
      )}
      {sale.status === "ISSUED" && activeNotes.length > 0 && (
        <Alert>
          <AlertDescription>
            This invoice has {activeNotes.join(", ")}, so it can&apos;t be edited{sale.can.correct ? " or cancelled. Cancel the note first." : "."}
          </AlertDescription>
        </Alert>
      )}
      {sale.status === "ISSUED" && !sale.closed && activeNotes.length === 0 && (!sale.can.amend || sale.payments.length > 0) && (
        <Alert>
          <AlertDescription>
            {!sale.can.amend && (
              <p>
                {refuse.fullyPaid().message}
                {sale.can.correct && " Or use Return or correct."}
              </p>
            )}
            {sale.payments.length > 0 && <p>{refuse.hasPayments(sale.payments.map((p) => p.number), "Take them off the invoice before cancelling it.").message}</p>}
          </AlertDescription>
        </Alert>
      )}
      {draft && shortages.length > 0 && (
        <Alert role="alert">
          <AlertDescription>
            Short of:{" "}
            {shortages.map((s, i) => (
              <Fragment key={s.itemId}>
                {i > 0 && ", "}
                <Link href={`/stock/${s.itemId}`} className={LINK}>
                  {s.itemName}
                </Link>{" "}
                {s.shortBy} {s.unit}
              </Fragment>
            ))}
          </AlertDescription>
        </Alert>
      )}
      {draft && !sale.companyComplete && (
        <Alert>
          <AlertDescription>
            <ProfileMissing canEdit={canEditCompany} />
          </AlertDescription>
        </Alert>
      )}
      {draft && !sale.supplyTypeKnown && (
        <Alert>
          <AlertDescription>
            The buyer&apos;s state is missing, so the tax split is a guess.{" "}
            <Link href={`/sales/${sale.id}/edit`} className={LINK}>
              Choose it in the draft
            </Link>
            .
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{sale.billOfSupply ? "Bill of supply" : "Invoice"}</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  {
                    label: "Customer",
                    value: (
                      <Link href={`/contacts/${sale.buyer.contactId}`} className={LINK}>
                        {sale.buyer.name}
                      </Link>
                    ),
                  },
                  { label: "Customer GSTIN", value: sale.buyer.gstin && <span className="font-mono">{sale.buyer.gstin}</span> },
                  { label: "Customer's state", value: sale.buyer.stateName },
                  { label: "Invoice date", value: formatDay(sale.invoiceDate) },
                  { label: "Due date", value: formatDay(sale.dueDay) },
                  { label: "Supply type", value: SUPPLY[sale.supplyType] },
                  { label: "Note", value: sale.note, wide: true },
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Items</CardTitle>
            </CardHeader>
            <CardContent>
              {/* On a phone each line is a small block, so price, tax and amount are all in view without sideways scroll. */}
              <ul className="divide-y sm:hidden">
                {sale.lines.map((l) => (
                  <li key={l.lineNo} className="space-y-1 py-3 first:pt-0 last:pb-0">
                    <p className="font-medium">
                      {l.lineNo}. {l.itemName}
                    </p>
                    {l.hsn && <p className="text-xs text-muted-foreground">HSN {l.hsn}</p>}
                    {!l.tracksStock && <p className="text-xs text-muted-foreground">Service — no stock change</p>}
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums">
                      <MobileCell label="Qty" value={`${l.quantity} ${l.unitName}`} />
                      {Number(l.returned) > 0 && <MobileCell label="Returned" value={l.returned} />}
                      <MobileCell label="Price" value={formatMoney(l.unitPrice)} />
                      {draft && <MobileCell label="On hand" value={l.onHand ?? "—"} />}
                      {draft && <MobileCell label="Short by" value={l.shortBy ?? "—"} danger={Boolean(l.shortBy)} />}
                      <MobileCell label="Taxable" value={formatMoney(l.taxableAmount)} />
                      <MobileCell label="GST %" value={l.taxRate} />
                      <MobileCell label="Amount" value={formatMoney(l.lineTotal)} strong />
                    </dl>
                  </li>
                ))}
              </ul>
              <Table className="max-sm:hidden">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className={PIN_NO}>
                      {/* 24px plus the cell's padding: the 40px the item column is pinned at. */}
                      <span className="block w-6">#</span>
                    </TableHead>
                    <TableHead className={PIN_ITEM}>Item</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    {draft && <TableHead className="text-right">On hand</TableHead>}
                    {draft && <TableHead className="text-right">Short by</TableHead>}
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Taxable</TableHead>
                    <TableHead className="text-right">GST %</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {sale.lines.map((l) => (
                    <TableRow key={l.lineNo} className="hover:bg-transparent">
                      <TableCell className={PIN_NO}>{l.lineNo}</TableCell>
                      <TableCell className={PIN_ITEM}>
                        <Link href={`/items/${l.itemId}`} className={`block ${LINK}`}>{l.itemName}</Link>
                        {l.hsn && <span className="block text-xs text-muted-foreground">HSN {l.hsn}</span>}
                        {!l.tracksStock && <span className="block text-xs text-muted-foreground">Service — no stock change</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        {l.quantity} {l.unitName}
                        {Number(l.returned) > 0 && <span className="block text-xs text-muted-foreground">{l.returned} returned</span>}
                      </TableCell>
                      {draft && <TableCell className="text-right">{l.onHand ? <Link href={`/stock/${l.itemId}`} className={LINK}>{l.onHand}</Link> : "—"}</TableCell>}
                      {draft && <TableCell className={`text-right ${l.shortBy ? "text-destructive" : ""}`}>{l.shortBy ?? "—"}</TableCell>}
                      <TableCell className="text-right">{formatMoney(l.unitPrice)}</TableCell>
                      <TableCell className="text-right">{formatMoney(l.taxableAmount)}</TableCell>
                      <TableCell className="text-right">{l.taxRate}</TableCell>
                      <TableCell className="text-right">{formatMoney(l.lineTotal)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Totals</CardTitle>
            </CardHeader>
            <CardContent>
              <TotalsRows totals={sale.totals} supplyType={sale.supplyType} provisional={draft && !sale.supplyTypeKnown} />
              {sale.billOfSupplyStatement && <p className="mt-2 text-xs text-muted-foreground">{sale.billOfSupplyStatement}</p>}
            </CardContent>
          </Card>
          {sale.status === "ISSUED" && (
            <DocumentPayments direction="RECEIVED" documentId={sale.id} contactId={sale.buyer.contactId} paid={sale.paid} due={sale.due} debitNotes={sale.debitNotes} credited={sale.credited} payments={sale.payments} canPay={sale.can.pay} />
          )}
          {sale.status !== "CANCELLED" && <EwayBillCard key={sale.ewayBill.number} doc="SALE" id={sale.id} ewayBill={sale.ewayBill} mayBeNeeded={sale.ewayBill.mayBeNeeded} />}
          {sale.notes.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Credit and debit notes</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {sale.notes.map((n) => (
                    <li key={n.id} className="flex justify-between gap-3 tabular-nums">
                      <span className="min-w-0">
                        <Link href={`/notes/${n.id}`} className={LINK}>
                          {n.number}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          {formatDay(n.date)}
                          {n.cancelled && " · Cancelled"}
                        </span>
                      </span>
                      <span className="shrink-0">{formatMoney(n.total)}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Stock</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {sale.stock.length === 0 ? (
                <p className="text-muted-foreground">{draft ? "Stock goes out when the invoice is issued." : "No stock changes."}</p>
              ) : (
                <ul className="space-y-2">
                  {sale.stock.map((s, i) => (
                    <li key={`${s.kind}-${s.lineNo}-${i}`} className="flex justify-between gap-3 tabular-nums">
                      <Link href={`/stock/${s.itemId}`} className={LINK}>
                        {formatSigned(s.quantity)} {s.unit} · {s.itemName}
                      </Link>
                      <span className="shrink-0 text-xs text-muted-foreground">{KIND[s.kind]}</span>
                    </li>
                  ))}
                </ul>
              )}
              {sale.number && sale.lines.some((l) => !l.tracksStock) && <p className="text-muted-foreground">Service lines don&apos;t change stock.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4">
                {sale.history.map((e) => (
                  <li key={`${e.event}-${e.at}`} className="space-y-1">
                    <p className="text-sm text-foreground">{eventText(e)}</p>
                    <p className="text-xs text-muted-foreground" title={formatDayTime(e.at)}>
                      {[e.by.name, ago(new Date(e.at), now)].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          <RecentActivity entries={activity} vocab={INVOICE_VOCAB} />
        </div>
      </div>
    </div>
  );
}

function MobileCell({ label, value, strong, danger }: { label: string; value: string; strong?: boolean; danger?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`text-right ${strong ? "font-medium" : ""} ${danger ? "text-destructive" : ""}`}>{value}</dd>
    </div>
  );
}
