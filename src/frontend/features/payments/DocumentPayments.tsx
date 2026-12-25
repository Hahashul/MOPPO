import Link from "next/link";
import type { DocumentPayment } from "@/backend/modules/payments/schema";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { DIRECTION, modeLabel } from "./labels";

const LINK = "inline-block py-0.5 text-primary underline-offset-4 hover:underline";

type Props = {
  direction: "RECEIVED" | "PAID";
  documentId: string;
  contactId: string;
  paid: string;
  due: string;
  /** Invoices only: added by debit notes, taken off by credit notes. */
  debitNotes?: string;
  credited?: string;
  payments: DocumentPayment[];
  canPay: boolean;
};

/** Paid, due and the payments on one invoice or bill, with the link that records the next one. */
export function DocumentPayments({ direction, documentId, contactId, paid, due, debitNotes = "0", credited = "0", payments, canPay }: Props) {
  const d = DIRECTION[direction];
  // Nothing due: "Paid" when money came in, else "Credited".
  const chip =
    direction === "PAID"
      ? Number(due) > 0
        ? Number(paid) > 0 && "Part paid"
        : Number(paid) > 0 ? "Paid in full" : Number(credited) > 0 && "Credited"
      : Number(due) > 0
        ? Number(paid) > 0 ? "Part paid" : "Unpaid"
        : Number(paid) > 0 ? "Paid" : "Credited";
  const rows = [
    ["Debit notes", debitNotes],
    ["Paid", paid],
    ["Credited", credited],
  ].filter(([label, value]) => label === "Paid" || Number(value) > 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          Payments
          {chip && <Badge>{chip}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <dl className="space-y-2 tabular-nums">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{formatMoney(value)}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Due</dt>
            <dd className="font-medium">{formatMoney(due)}</dd>
          </div>
        </dl>
        {payments.length === 0 ? (
          <p className="text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="space-y-2">
            {payments.map((p) => (
              <li key={p.allocationId} className="flex justify-between gap-3 tabular-nums">
                <span className="min-w-0">
                  <Link href={`/payments/${p.paymentId}`} className={LINK}>
                    {p.number}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {formatDay(p.paidOn)} · {modeLabel(p.mode)}
                  </span>
                </span>
                <span className="shrink-0">{formatMoney(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        {canPay && Number(due) > 0 && (
          <Button variant="outline" className="w-full" nativeButton={false} render={<Link href={`/payments/new?direction=${d.path}&contact=${contactId}&document=${documentId}`} />}>
            {d.record}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
