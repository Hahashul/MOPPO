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
  payments: DocumentPayment[];
  canPay: boolean;
};

/** Paid, due and the payments on one invoice or bill, with the link that records the next one. */
export function DocumentPayments({ direction, documentId, contactId, paid, due, payments, canPay }: Props) {
  const d = DIRECTION[direction];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          Payments
          {Number(paid) > 0 && <Badge>{Number(due) > 0 ? "Part paid" : "Paid in full"}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <dl className="space-y-2 tabular-nums">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Paid</dt>
            <dd>{formatMoney(paid)}</dd>
          </div>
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
