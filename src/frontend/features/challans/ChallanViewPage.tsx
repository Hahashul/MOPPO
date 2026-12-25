import Link from "next/link";
import type { ChallanView } from "@/backend/modules/challans/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { TotalsRows } from "@/frontend/features/sales/Totals";
import { ChallanButtons } from "./ChallanButtons";
import { ChallanStatusBadge } from "./ChallanStatusBadge";
import { EwayBillCard } from "./EwayBillCard";
import { PURPOSE_LABEL } from "./labels";

export function ChallanViewPage({ challan: c }: { challan: ChallanView }) {
  return (
    <div className="space-y-6">
      <RecordName name={c.number} />
      <PageHeader title={c.number} badge={<ChallanStatusBadge status={c.status} />} caption={c.buyer.name} action={<ChallanButtons challan={c} />} />
      {c.status === "OPEN" && <p className="text-sm text-muted-foreground">Still counted in your stock: a challan moves no stock.</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Challan</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Sent to", value: <TextLink href={`/contacts/${c.buyer.contactId}`}>{c.buyer.name}</TextLink> },
                  { label: "GSTIN", value: c.buyer.gstin && <span className="font-mono">{c.buyer.gstin}</span> },
                  { label: "State", value: c.buyer.stateName },
                  { label: "Purpose", value: PURPOSE_LABEL[c.purpose] },
                  { label: "Challan date", value: formatDay(c.challanDate) },
                  { label: "Vehicle number", value: c.vehicle },
                  { label: "Transporter", value: c.transporter },
                  { label: "Note", value: c.note, wide: true },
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
                    <TableHead className="text-right">Sent</TableHead>
                    <TableHead className="text-right">Returned</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {c.lines.map((l) => (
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
                      <TableCell className="text-right">{l.returned}</TableCell>
                      <TableCell className="text-right">{formatMoney(l.unitPrice)}</TableCell>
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
              <CardTitle>Value</CardTitle>
            </CardHeader>
            <CardContent>
              <TotalsRows totals={c.totals} supplyType={c.supplyType} />
            </CardContent>
          </Card>
          {c.status !== "CANCELLED" && <EwayBillCard key={c.ewayBill.number} doc="CHALLAN" id={c.id} ewayBill={c.ewayBill} mayBeNeeded={c.ewayBill.mayBeNeeded} />}
          {c.invoice && (
            <Card>
              <CardHeader>
                <CardTitle>Invoice</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <TextLink href={`/sales/${c.invoice.id}`}>{c.invoice.number ?? "Draft invoice"}</TextLink>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
