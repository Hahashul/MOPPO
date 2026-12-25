import Link from "next/link";
import type { QuotationView } from "@/backend/modules/quotations/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { TotalsRows } from "@/frontend/features/sales/Totals";
import { QuotationButtons } from "./QuotationButtons";
import { QuotationStatusBadge } from "./QuotationStatusBadge";

export function QuotationViewPage({ quotation: q }: { quotation: QuotationView }) {
  return (
    <div className="space-y-6">
      <RecordName name={q.number} />
      <PageHeader title={q.number} badge={<QuotationStatusBadge status={q.status} expired={q.expired} />} caption={q.buyer.name} action={<QuotationButtons quotation={q} />} />
      {q.invoice && (
        <Alert>
          <AlertDescription>
            <p>
              <TextLink href={`/sales/${q.invoice.id}`}>{q.invoice.number ? `Invoice ${q.invoice.number}` : "A draft invoice"}</TextLink> was made from this quotation, so it can&apos;t be changed.
            </p>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Quotation</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Customer", value: <TextLink href={`/contacts/${q.buyer.contactId}`}>{q.buyer.name}</TextLink> },
                  { label: "Customer GSTIN", value: q.buyer.gstin && <span className="font-mono">{q.buyer.gstin}</span> },
                  { label: "Customer's state", value: q.buyer.stateName },
                  { label: "Quotation date", value: formatDay(q.quoteDate) },
                  { label: "Valid until", value: q.validUntil && formatDay(q.validUntil) },
                  { label: "Note", value: q.note, wide: true },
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
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">GST %</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {q.lines.map((l) => (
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
                      <TableCell className="text-right">{formatMoney(l.unitPrice)}</TableCell>
                      <TableCell className="text-right">{l.taxRate}</TableCell>
                      <TableCell className="text-right">{formatMoney(l.lineTotal)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Totals</CardTitle>
          </CardHeader>
          <CardContent>
            <TotalsRows totals={q.totals} supplyType={q.supplyType} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
