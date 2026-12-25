import Link from "next/link";
import type { PaymentView } from "@/backend/modules/payments/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Badge } from "@/frontend/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay, formatDayTime } from "@/frontend/features/stock/format";
import { DIRECTION, modeLabel } from "./labels";
import { PaymentButtons } from "./PaymentButtons";
import { RemoveAllocation } from "./RemoveAllocation";
import { StatusChip } from "./StatusChip";

const LINK = "inline-block py-0.5 text-primary underline-offset-4 hover:underline";

export function PaymentViewPage({ payment }: { payment: PaymentView }) {
  const d = DIRECTION[payment.direction];
  const cancelled = payment.status === "CANCELLED";
  const docPath = payment.direction === "RECEIVED" ? "sales" : "purchases";
  // A refund goes the other way: money out to a customer, money in from a supplier.
  const who = payment.isRefund ? DIRECTION[payment.direction === "PAID" ? "RECEIVED" : "PAID"].who : d.who;
  const creditHref = payment.refundOf?.paymentId
    ? `/payments/${payment.refundOf.paymentId}`
    : `/${payment.direction === "PAID" ? "notes" : "supplier-returns"}/${payment.refundOf?.noteId}`;
  const active = payment.allocations.filter((a) => !a.removedAt);
  const removed = payment.allocations.filter((a) => a.removedAt);

  return (
    <div className="space-y-6">
      <RecordName name={payment.number} />
      <PageHeader
        title={payment.number}
        badge={
          <>
            <StatusChip status={payment.status} />
            <Badge className="text-foreground">{payment.direction === "RECEIVED" ? "Received" : "Paid"}</Badge>
            {payment.isRefund && <Badge className="text-foreground">Refund</Badge>}
          </>
        }
        caption={`${payment.direction === "RECEIVED" ? "From" : "To"} ${payment.contactName}`}
        action={<PaymentButtons payment={payment} />}
      />
      {cancelled && (
        <Alert>
          <AlertDescription>
            Cancelled on {payment.cancelledAt && formatDay(payment.cancelledAt)}
            {payment.cancelledBy?.name ? ` by ${payment.cancelledBy.name}` : ""}. Reason: {payment.cancelReason?.replace(/\.+$/, "")}.
          </AlertDescription>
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
                  {
                    label: who,
                    value: (
                      <Link href={`/contacts/${payment.contactId}`} className={LINK}>
                        {payment.contactName}
                      </Link>
                    ),
                  },
                  { label: "Date", value: formatDay(payment.paidOn) },
                  { label: "Mode", value: modeLabel(payment.mode) },
                  {
                    label: payment.direction === "RECEIVED" ? "Received in" : "Paid from",
                    value: payment.setOffWith ? (
                      "No money moved"
                    ) : (
                      <>
                        {payment.account?.name ?? "No account"}
                        {payment.accountNote && <span className="block text-xs text-muted-foreground">{payment.accountNote}</span>}
                      </>
                    ),
                  },
                  { label: "Reference", value: payment.reference },
                  { label: "Recorded", value: [payment.createdBy.name, formatDayTime(payment.createdAt)].filter(Boolean).join(" · ") },
                  ...(payment.refundOf ? [{ label: "Refund of", value: <Link href={creditHref} className={LINK}>{payment.refundOf.number}</Link> }] : []),
                  ...(payment.setOffWith ? [{ label: "Set off with", value: <Link href={`/payments/${payment.setOffWith.paymentId}`} className={LINK}>{payment.setOffWith.number}</Link> }] : []),
                  { label: "Note", value: payment.note, wide: true },
                ]}
              />
            </CardContent>
          </Card>
          {!payment.isRefund && <Card>
            <CardHeader>
              <CardTitle>Settles</CardTitle>
            </CardHeader>
            <CardContent>
              {payment.allocations.length === 0 ? (
                <p className="text-sm text-muted-foreground">Not settling any {d.doc}. The whole amount is on account.</p>
              ) : (
                <ul className="divide-y">
                  {[...active, ...removed].map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 text-sm first:pt-0 last:pb-0">
                      <div className="min-w-0 space-y-1">
                        <p className="font-medium">
                          <Link href={a.documentType === "OPENING" ? `/contacts/${payment.contactId}` : a.documentType === "REFUND" ? `/payments/${a.documentId}` : `/${docPath}/${a.documentId}`} className={LINK}>
                            {a.documentType === "OPENING" && "Old balance "}
                            {a.documentType === "REFUND" && "Refund "}
                            {a.documentNumber ?? d.doc}
                          </Link>
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Total {formatMoney(a.documentTotal)} · Due now {formatMoney(a.documentDue)}
                        </p>
                        {a.removedAt && (
                          <p className="text-xs text-muted-foreground">
                            Taken off on {formatDay(a.removedAt)}
                            {a.removedBy?.name ? ` by ${a.removedBy.name}` : ""}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`tabular-nums ${a.removedAt ? "text-muted-foreground line-through" : ""}`}>{formatMoney(a.amount)}</span>
                        {payment.can.removeAllocation && !a.removedAt && a.documentType !== "REFUND" && <RemoveAllocation payment={payment} allocationId={a.id} documentNumber={a.documentNumber} />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Amount</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm tabular-nums">
                <Row label="Amount" value={formatMoney(payment.amount)} />
                {!payment.isRefund && (
                  <>
                    <Row label="Settles" value={formatMoney(payment.allocated)} />
                    <Row label="Not yet matched" value={formatMoney(payment.onAccount)} strong />
                  </>
                )}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-medium" : undefined}>{value}</dd>
    </div>
  );
}
