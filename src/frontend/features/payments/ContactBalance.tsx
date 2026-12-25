import Link from "next/link";
import type { BalanceSide, ContactBalance as Balance } from "@/backend/modules/payments/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { DIRECTION } from "./labels";

type SideLinks = { open?: string; onAccount: string; credit?: string };

function Side({ title, side, noun, links }: { title: string | null; side: BalanceSide; noun: string; links: SideLinks }) {
  const due = Number(side.due) > 0;
  const spare = Number(side.onAccount) > 0;
  const net = Number(side.net);
  // Credit from notes has its own row: it is not on the Payments page.
  const credit = links.credit ? Number(side.unusedCredit) : 0;
  const payments = credit ? (Number(side.onAccount) - credit).toFixed(2) : side.onAccount;
  return (
    <div className="space-y-2">
      {title && <p className="text-label text-muted-foreground">{title}</p>}
      <dl className="space-y-2 text-sm tabular-nums">
        <Row label={`Open ${noun}`} value={due ? `${side.openCount} · ${formatMoney(side.due)}` : "None"} href={due ? links.open : undefined} />
        {Number(payments) > 0 && (
          <Row label={credit ? "Payments not yet matched" : `Not yet matched to ${noun === "bills" ? "a bill" : "an invoice"}`} value={formatMoney(payments)} href={links.onAccount} />
        )}
        {credit > 0 && <Row label="Credit notes not used" value={formatMoney(side.unusedCredit)} href={links.credit} />}
        {due && spare && <Row label={net < 0 ? "Left to match" : "Net due"} value={formatMoney(net < 0 ? side.net.replace("-", "") : side.net)} strong />}
      </dl>
    </div>
  );
}

function Row({ label, value, strong, href }: { label: string; value: string; strong?: boolean; href?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-medium" : undefined}>{href ? <TextLink href={href}>{value}</TextLink> : value}</dd>
    </div>
  );
}

/** What a contact owes or is owed, from the payments service, with the buttons that record the next payment. */
export function ContactBalance({ balance, contactId, canOpenStatement, className }: { balance: Balance; contactId: string; canOpenStatement: boolean; className?: string }) {
  const links = (dir: "RECEIVED" | "PAID"): SideLinks => ({
    open: canOpenStatement ? `/reports/statement/${contactId}?side=${dir === "RECEIVED" ? "RECEIVABLE" : "PAYABLE"}` : undefined,
    onAccount: `/payments?contact=${contactId}${dir === "PAID" ? "&direction=PAID" : ""}`,
    credit: dir === "RECEIVED" ? `/notes?customer=${contactId}&kind=SALE_CREDIT` : `/supplier-returns?supplier=${contactId}`,
  });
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
        {customer && <Side title={balance.type === "BOTH" ? "Customer" : null} side={balance.receivable} noun="invoices" links={links("RECEIVED")} />}
        {supplier && balance.payable && <Side title={balance.type === "BOTH" ? "Supplier" : null} side={balance.payable} noun="bills" links={links("PAID")} />}
        <div className="flex flex-col gap-2">
          {customer && link("RECEIVED")}
          {supplier && balance.payable && link("PAID")}
        </div>
      </CardContent>
    </Card>
  );
}
