import Link from "next/link";
import type { ReactNode } from "react";
import type { PaymentList } from "@/backend/modules/payments/schema";
import type { SaleList } from "@/backend/modules/sales/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { DIRECTION, modeLabel } from "@/frontend/features/payments/labels";
import { StatusChip as PaymentStatus } from "@/frontend/features/payments/StatusChip";
import { StatusChip as SaleStatus } from "@/frontend/features/sales/StatusChip";
import { formatDay } from "@/frontend/features/stock/format";

type Row = { id: string; href: string; title: string; detail: string; amount: string; status: ReactNode };

/** Same rows as the supplier's bills card. */
function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="divide-y">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={r.href} className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            <span className="min-w-0">
              <span className="block truncate font-medium">{r.title}</span>
              <span className="block text-xs text-muted-foreground">{r.detail}</span>
            </span>
            <span className="flex shrink-0 items-center gap-3">
              <span className="tabular-nums">{formatMoney(r.amount)}</span>
              <span className="flex w-20 justify-end">{r.status}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function RecordCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">{children}</CardContent>
    </Card>
  );
}

export function ContactInvoices({ contactId, sales }: { contactId: string; sales: SaleList }) {
  return (
    <RecordCard title="Invoices">
      {sales.rows.length === 0 ? (
        <p className="text-muted-foreground">No invoices yet.</p>
      ) : (
        <Rows
          rows={sales.rows.map((r) => ({
            id: r.id, href: `/sales/${r.id}`, title: r.number ?? "Draft", detail: formatDay(r.invoiceDate), amount: r.total,
            status: <SaleStatus status={r.status} />,
          }))}
        />
      )}
      {sales.total > sales.rows.length && <TextLink href={`/sales?customer=${contactId}`}>All {sales.total} invoices →</TextLink>}
    </RecordCard>
  );
}

/** Money received and money paid; a contact that is both has both lists. */
export function ContactPayments({ contactId, lists }: { contactId: string; lists: { direction: "RECEIVED" | "PAID"; list: PaymentList }[] }) {
  const used = lists.filter((l) => l.list.total > 0);
  return (
    <RecordCard title="Payments">
      {used.length === 0 && <p className="text-muted-foreground">No payments yet.</p>}
      {used.map(({ direction, list }) => {
        const noun = DIRECTION[direction].noun;
        return (
          <div key={direction} className="space-y-3">
            <Rows
              rows={list.rows.map((r) => ({
                id: r.id, href: `/payments/${r.id}`, title: r.number, detail: `${formatDay(r.paidOn)} · ${modeLabel(r.mode)}`, amount: r.amount,
                status: <PaymentStatus status={r.status} />,
              }))}
            />
            <TextLink href={`/payments?contact=${contactId}${direction === "PAID" ? "&direction=PAID" : ""}`}>
              {list.total > list.rows.length ? `All ${list.total} ${noun}s →` : `All ${noun}s →`}
            </TextLink>
          </div>
        );
      })}
    </RecordCard>
  );
}
