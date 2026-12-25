import Link from "next/link";
import type { OrderView } from "@/backend/modules/purchase-orders/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { TotalsRows } from "@/frontend/features/purchases/Totals";
import { OrderButtons } from "./OrderButtons";
import { OrderStatusBadge } from "./OrderStatusBadge";

const BILL = { DRAFT: "Draft", RECEIVED: "Received", CANCELLED: "Cancelled" };

export function OrderViewPage({ order: o }: { order: OrderView }) {
  return (
    <div className="space-y-6">
      <RecordName name={o.number} />
      <PageHeader title={o.number} badge={<OrderStatusBadge status={o.status} late={o.late} />} caption={o.supplier.name} action={<OrderButtons order={o} />} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Order</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Supplier", value: <TextLink href={`/contacts/${o.supplier.id}`}>{o.supplier.name}</TextLink> },
                  { label: "Supplier GSTIN", value: o.supplier.gstin && <span className="font-mono">{o.supplier.gstin}</span> },
                  { label: "Order date", value: formatDay(o.orderDate) },
                  { label: "Expected date", value: o.expectedDate && formatDay(o.expectedDate) },
                  { label: "Note", value: o.note, wide: true },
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
                    <TableHead>#</TableHead>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Ordered</TableHead>
                    <TableHead className="text-right">Received</TableHead>
                    <TableHead className="text-right">Left</TableHead>
                    <TableHead className="text-right">Rate</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {o.lines.map((l) => (
                    <TableRow key={l.lineNo} className="hover:bg-transparent">
                      <TableCell className="text-muted-foreground">{l.lineNo}</TableCell>
                      <TableCell className="whitespace-normal">
                        <Link href={`/items/${l.itemId}`} className="block text-primary underline-offset-4 hover:underline">
                          {l.itemName}
                        </Link>
                        {l.hsn && <span className="block text-xs text-muted-foreground">HSN {l.hsn}</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        {l.quantity} {l.unitName}
                      </TableCell>
                      <TableCell className="text-right">{l.received}</TableCell>
                      <TableCell className="text-right">{l.left}</TableCell>
                      <TableCell className="text-right">{formatMoney(l.rate)}</TableCell>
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
              <TotalsRows totals={o.totals} supplyType={o.supplyType} registration={null} claimsInputTax={false} />
            </CardContent>
          </Card>
          {o.bills.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Bills</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {o.bills.map((b) => (
                    <li key={b.id} className="flex justify-between gap-3">
                      <TextLink href={`/purchases/${b.id}`}>{b.number ?? (b.billNo ? `Bill ${b.billNo}` : "Draft bill")}</TextLink>
                      <span className="text-muted-foreground">{BILL[b.status]}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
