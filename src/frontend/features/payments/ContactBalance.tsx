import Link from "next/link";
import type { BalanceSide, ContactBalance as Balance } from "@/backend/modules/payments/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { formatMoney } from "@/frontend/features/items/format";
import { DIRECTION } from "./labels";

function Side({ title, side, noun }: { title: string | null; side: BalanceSide; noun: string }) {
  const due = Number(side.due) > 0;
  const spare = Number(side.onAccount) > 0;
  const net = Number(side.net);
  return (
    <div className="space-y-2">
      {title && <p className="text-label text-muted-foreground">{title}</p>}
      <dl className="space-y-2 text-sm tabular-nums">
        <Row label={`Open ${noun}`} value={due ? `${side.openCount} · ${formatMoney(side.due)}` : "None"} />
        {spare && <Row label="On account" value={formatMoney(side.onAccount)} />}
        {due && spare && <Row label={net < 0 ? "Left on account" : "Net due"} value={formatMoney(net < 0 ? side.net.replace("-", "") : side.net)} strong />}
      </dl>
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

/** What a contact owes or is owed, from the payments service, with the buttons that record the next payment. */
export function ContactBalance({ balance, contactId, className }: { balance: Balance; contactId: string; className?: string }) {
  const customer = balance.type !== "SUPPLIER";
  const supplier = balance.type !== "CUSTOMER";
  const link = (dir: "RECEIVED" | "PAID") => (
    <Button variant="outline" className="w-full" nativeButton={false} render={<Link href={`/payments/new?direction=${DIRECTION[dir].path}&contact=${contactId}`} />}>
      {DIRECTION[dir].record}
    </Button>
  );
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Balance</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {customer && <Side title={balance.type === "BOTH" ? "Customer" : null} side={balance.receivable} noun="invoices" />}
        {supplier && balance.payable && <Side title={balance.type === "BOTH" ? "Supplier" : null} side={balance.payable} noun="bills" />}
        <div className="flex flex-col gap-2">
          {customer && link("RECEIVED")}
          {supplier && balance.payable && link("PAID")}
        </div>
      </CardContent>
    </Card>
  );
}
