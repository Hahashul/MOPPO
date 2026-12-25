import Link from "next/link";
import type { NoteView } from "@/backend/modules/notes/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Badge } from "@/frontend/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { EwayBillCard } from "@/frontend/features/challans/EwayBillCard";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { ago } from "@/frontend/features/activity/RecentActivity";
import { formatMoney } from "@/frontend/features/items/format";
import { TakeOffCredit } from "@/frontend/features/payments/credit-dialogs";
import { TotalsRows } from "@/frontend/features/sales/Totals";
import { formatDay, formatDayTime, formatSigned } from "@/frontend/features/stock/format";
import { CONDITION_LABEL, KIND_LABEL } from "./labels";
import { NoteButtons } from "./NoteButtons";
import { NoteStatus } from "./NoteStatus";

const LINK = "inline-block py-0.5 text-primary underline-offset-4 hover:underline";

export function NoteViewPage({ note, canManage }: { note: NoteView; canManage: boolean }) {
  // Server component: rendered once per request, so the clock read is stable.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const active = note.status === "ACTIVE";
  const cancelled = note.history.find((e) => e.event === "CANCELLED");

  return (
    <div className="space-y-6">
      <RecordName name={note.number} />
      <PageHeader
        title={note.number}
        badge={
          <>
            <Badge>{KIND_LABEL[note.kind]}</Badge>
            <NoteStatus status={note.status} />
          </>
        }
        caption={`${note.party.name} · against ${note.invoiceNumber}`}
        action={<NoteButtons note={note} />}
      />
      {!active && cancelled && (
        <Alert>
          <AlertDescription>
            Cancelled on {formatDay(cancelled.at)}
            {cancelled.by.name && ` by ${cancelled.by.name}`}. Reason: {note.cancelReason?.replace(/\.+$/, "")}.
          </AlertDescription>
        </Alert>
      )}
      {note.closed && (
        <Alert>
          <AlertDescription>{note.closed} It can&apos;t be cancelled.</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Customer", value: <Link href={`/contacts/${note.contactId}`} className={LINK}>{note.party.name}</Link> },
                  { label: "Against invoice", value: <Link href={`/sales/${note.saleId}`} className={LINK}>{note.invoiceNumber}</Link> },
                  { label: "Note date", value: formatDay(note.date) },
                  { label: "Invoice date", value: formatDay(note.invoiceDate) },
                  { label: "Reason", value: note.reason, wide: true },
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
                    <TableHead>Item</TableHead>
                    <TableHead>Condition</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Taxable</TableHead>
                    <TableHead className="text-right">GST %</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {note.lines.map((l) => (
                    <TableRow key={l.lineNo} className="hover:bg-transparent">
                      <TableCell className="min-w-32 whitespace-normal">
                        <Link href={`/items/${l.itemId}`} className={`block ${LINK}`}>{l.itemName}</Link>
                        {l.hsn && <span className="block text-xs text-muted-foreground">HSN {l.hsn}</span>}
                      </TableCell>
                      <TableCell>{CONDITION_LABEL[l.condition]}</TableCell>
                      <TableCell className="text-right">{l.condition === "NO_GOODS" ? "—" : `${l.quantity} ${l.unitName}`}</TableCell>
                      <TableCell className="text-right">{formatMoney(l.taxableAmount)}</TableCell>
                      <TableCell className="text-right">{l.taxRate}</TableCell>
                      <TableCell className="text-right">{formatMoney(l.total)}</TableCell>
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
              <TotalsRows totals={note.totals} supplyType={note.supplyType} />
            </CardContent>
          </Card>
          {active && <EwayBillCard key={note.ewayBill.number} doc="NOTE" id={note.id} ewayBill={note.ewayBill} />}
          {active && note.kind === "SALE_CREDIT" && (
            <Card>
              <CardHeader>
                <CardTitle>Credit</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-2 text-sm tabular-nums">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Used on this invoice</dt>
                    <dd>{formatMoney(note.usedOnInvoice)}</dd>
                  </div>
                  {note.usedElsewhere.map((u) => (
                    <div key={u.saleId} className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">
                        Used on <Link href={`/sales/${u.saleId}`} className={LINK}>{u.number}</Link>
                      </dt>
                      <dd className="flex items-center gap-2">
                        {formatMoney(u.amount)}
                        {canManage && <TakeOffCredit noteId={note.id} allocationId={u.allocationId} number={u.number} side="RECEIVED" />}
                      </dd>
                    </div>
                  ))}
                  {Number(note.refunded) > 0 && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Refunded</dt>
                      <dd>{formatMoney(note.refunded)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Not used yet</dt>
                    <dd className="font-medium">{formatMoney(note.unused)}</dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Stock</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {note.stock.length === 0 ? (
                <p className="text-muted-foreground">No stock changes.</p>
              ) : (
                <ul className="space-y-2">
                  {note.stock.map((s, i) => (
                    <li key={i} className="flex justify-between gap-3 tabular-nums">
                      <Link href={`/stock/${s.itemId}`} className={LINK}>
                        {formatSigned(s.quantity)} {s.unit} · {s.itemName}
                      </Link>
                      <span className="shrink-0 text-xs text-muted-foreground">{Number(s.quantity) > 0 ? "Returned, good" : "Return cancelled"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4">
                {note.history.map((e) => (
                  <li key={e.event} className="space-y-1">
                    <p className="text-sm text-foreground">{e.event === "CREATED" ? "Saved" : `Cancelled: ${note.cancelReason}`}</p>
                    <p className="text-xs text-muted-foreground" title={formatDayTime(e.at)}>
                      {[e.by.name, ago(new Date(e.at), now)].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
