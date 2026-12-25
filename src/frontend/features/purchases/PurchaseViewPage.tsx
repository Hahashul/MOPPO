import Link from "next/link";
import type { PurchaseView } from "@/backend/modules/purchases/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import type { RecordActivity } from "@/backend/database/audit";
import { BILL_VOCAB } from "@/frontend/features/activity/documents";
import { RecentActivity } from "@/frontend/features/activity/RecentActivity";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { ago } from "@/frontend/features/activity/RecentActivity";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay, formatDayTime, formatSigned } from "@/frontend/features/stock/format";
import { DocumentPayments } from "@/frontend/features/payments/DocumentPayments";
import { OverdueBadge } from "@/frontend/features/sales/OverdueBadge";
import { BillButtons } from "./BillButtons";
import { StatusChip } from "./StatusChip";
import { TotalsRows } from "./Totals";

const RETURN_KIND = { RETURNED: "Returned", RETURN_CANCELLED: "Return cancelled" } as const;
const SUPPLY = { INTRA: "Same state — CGST + SGST", INTER: "Other state — IGST" };
const LINK = "inline-block py-0.5 text-primary underline-offset-4 hover:underline";
// On a phone the table scrolls sideways; the line number and item stay put.
const PIN_NO = "sticky left-0 z-10 bg-card text-muted-foreground";
const PIN_ITEM = "sticky left-10 z-10 min-w-32 bg-card whitespace-normal";

function eventText(e: PurchaseView["history"][number]) {
  if (e.event === "CREATED") return "Draft created";
  if (e.event === "RECEIVED") return `Received as ${e.detail}`;
  if (e.event === "CANCELLED") return `Cancelled: ${e.detail}`;
  if (e.event === "SUPPLIER_RETURN") return `Supplier return ${e.detail} saved`;
  if (e.event === "RETURN_CANCELLED") return `Supplier return ${e.detail} cancelled`;
  return "Draft discarded";
}

/** Why a cancelled bill (or a discarded draft) is no longer live. */
function CancelledNote({ bill }: { bill: PurchaseView }) {
  const end = bill.history.find((e) => e.event === "CANCELLED" || e.event === "DISCARDED");
  if (!end) return null;
  const when = `on ${formatDay(end.at)}${end.by.name ? ` by ${end.by.name}` : ""}`;
  return (
    <Alert>
      <AlertDescription>
        {end.event === "DISCARDED"
          ? `Discarded ${when}. It never got a number and changed no stock.`
          : `Cancelled ${when}. Reason: ${bill.cancelReason?.replace(/\.+$/, "")}. Its stock was taken back out.`}
      </AlertDescription>
    </Alert>
  );
}

export function PurchaseViewPage({ bill, activity }: { bill: PurchaseView; activity: RecordActivity[] }) {
  // Server component: rendered once per request, so the clock read is stable.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const live = bill.returns.filter((r) => !r.cancelled).map((r) => r.number);

  return (
    <div className="space-y-6">
      <RecordName name={bill.number ?? "Draft"} />
      <PageHeader
        title={bill.number ?? "Discarded draft"}
        badge={
          <>
            <StatusChip status={bill.status} />
            {bill.overdue && <OverdueBadge />}
          </>
        }
        caption={[bill.supplier.name, bill.billNo && `Bill ${bill.billNo}`].filter(Boolean).join(" · ")}
        action={<BillButtons bill={bill} />}
      />
      <CancelledNote bill={bill} />
      {bill.status === "RECEIVED" && live.length > 0 && (
        <Alert>
          <AlertDescription>
            This bill has {live.join(", ")}, so it can&apos;t be cancelled. Cancel the {live.length > 1 ? "returns" : "return"} first.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Bill</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  {
                    label: "Supplier",
                    value: (
                      <Link href={`/contacts/${bill.supplier.id}`} className={LINK}>
                        {bill.supplier.name}
                      </Link>
                    ),
                  },
                  { label: "Supplier GSTIN", value: bill.supplier.gstin && <span className="font-mono">{bill.supplier.gstin}</span> },
                  { label: "Bill no.", value: bill.billNo },
                  { label: "Bill date", value: formatDay(bill.billDate) },
                  { label: "Due date", value: formatDay(bill.dueDay) },
                  { label: "Supply type", value: SUPPLY[bill.supplyType] },
                  { label: "Note", value: bill.note, wide: true },
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Items</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className={PIN_NO}>
                      {/* 24px plus the cell's padding: the 40px the item column is pinned at. */}
                      <span className="block w-6">#</span>
                    </TableHead>
                    <TableHead className={PIN_ITEM}>Item</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Rate</TableHead>
                    <TableHead className="text-right">Discount %</TableHead>
                    <TableHead className="text-right">Taxable</TableHead>
                    <TableHead className="text-right">GST %</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {bill.lines.map((l) => (
                    <TableRow key={l.lineNo} className="hover:bg-transparent">
                      <TableCell className={PIN_NO}>{l.lineNo}</TableCell>
                      <TableCell className={PIN_ITEM}>
                        <Link href={`/items/${l.itemId}`} className={`block ${LINK}`}>{l.itemName}</Link>
                        {l.hsn && <span className="block text-xs text-muted-foreground">HSN {l.hsn}</span>}
                        {bill.claimsInputTax && l.gstNotClaimable && <span className="block text-xs text-muted-foreground">GST can&apos;t be claimed</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        {l.quantity} {l.unitName}
                        {Number(l.received) < Number(l.quantity) && <span className="block text-xs text-muted-foreground">{l.received} received</span>}
                        {Number(l.returned) > 0 && <span className="block text-xs text-muted-foreground">{l.returned} returned</span>}
                        {l.alreadyCounted && <span className="block text-xs text-muted-foreground">In opening stock</span>}
                      </TableCell>
                      <TableCell className="text-right">{formatMoney(l.rate)}</TableCell>
                      <TableCell className="text-right">{l.discountPercent}</TableCell>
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
              <TotalsRows totals={bill.totals} supplyType={bill.supplyType} registration={bill.registration} claimsInputTax={bill.claimsInputTax} />
            </CardContent>
          </Card>
          {bill.status === "RECEIVED" && (
            <DocumentPayments direction="PAID" documentId={bill.id} contactId={bill.supplier.id} paid={bill.paid} due={bill.due} credited={bill.credited} payments={bill.payments} canPay={bill.can.pay} />
          )}
          {bill.returns.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Supplier returns</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {bill.returns.map((r) => (
                    <li key={r.id} className="flex justify-between gap-3 tabular-nums">
                      <span>
                        <Link href={`/supplier-returns/${r.id}`} className={LINK}>
                          {r.number}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          {[formatDay(r.date), r.short && "Short", r.cancelled && "Cancelled"].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className={r.cancelled ? "text-muted-foreground line-through" : undefined}>{formatMoney(r.total)}</span>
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
              {bill.stock.length === 0 ? (
                <p className="text-muted-foreground">No stock changes.</p>
              ) : (
                <ul className="space-y-2">
                  {bill.stock.map((s, i) => (
                    <li key={i} className="flex justify-between gap-3 tabular-nums">
                      <Link href={`/stock/${s.itemId}`} className={LINK}>
                        {formatSigned(s.quantity)} {s.unit} · {s.itemName}
                      </Link>
                      {s.kind === "RETURNED" || s.kind === "RETURN_CANCELLED" ? (
                        <span className="shrink-0 text-xs text-muted-foreground">{RETURN_KIND[s.kind]}</span>
                      ) : (
                        s.unitCost && <span className="shrink-0 text-muted-foreground">{formatMoney(s.unitCost)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {bill.number && bill.lines.some((l) => !l.tracksStock) && <p className="text-muted-foreground">Service lines don&apos;t change stock.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4">
                {bill.history.map((e) => (
                  <li key={`${e.event}-${e.at}-${e.detail}`} className="space-y-1">
                    <p className="text-sm text-foreground">{eventText(e)}</p>
                    <p className="text-xs text-muted-foreground" title={formatDayTime(e.at)}>
                      {[e.by.name, ago(new Date(e.at), now)].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          <RecentActivity entries={activity} vocab={BILL_VOCAB} />
        </div>
      </div>
    </div>
  );
}
