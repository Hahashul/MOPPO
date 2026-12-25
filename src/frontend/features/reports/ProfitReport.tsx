import type { ReactNode } from "react";
import { DateBox } from "@/frontend/components/moppo/date-box";
import Link from "next/link";
import type { ProfitFigures, ProfitReport, ReportResult } from "@/backend/modules/reports/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { money, monthText, qty } from "./format";

function Figures({ title, first, rows, quantity }: { title: string; first: string; rows: (ProfitFigures & { key: string; name: ReactNode; quantity?: string })[]; quantity?: boolean }) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{first}</TableHead>
              {quantity && <TableHead className="text-right">Quantity</TableHead>}
              <TableHead className="text-right">Sales (₹)</TableHead>
              <TableHead className="text-right">Cost (₹)</TableHead>
              <TableHead className="text-right">Profit (₹)</TableHead>
              <TableHead className="text-right">Margin</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="tabular-nums">
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell className="whitespace-normal">{r.name}</TableCell>
                {quantity && <TableCell className="text-right">{qty(r.quantity!)}</TableCell>}
                <TableCell className="text-right">{money(r.sales)}</TableCell>
                <TableCell className="text-right">{money(r.cost)}</TableCell>
                <TableCell className="text-right">{money(r.profit)}</TableCell>
                <TableCell className="text-right">{r.marginPercent}%</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** Gross profit by month, item and customer: the same rows as the dashboard card. */
export function ProfitReportPage({ result }: { result: ReportResult<ProfitReport> }) {
  const r = result.ok ? result.data : null;
  return (
    <div className="space-y-6">
      <PageHeader title="Gross profit" caption={r?.basis} />
      <TextLink href="/reports">Back to Reports</TextLink>
      <form key={r ? `${r.from}|${r.to}` : "refused"} className="flex flex-wrap items-center gap-2">
        <DateBox label="From" name="from" aria-label="From" required defaultValue={r?.from} className="w-40" />
        <DateBox label="To" name="to" aria-label="To" required defaultValue={r?.to} className="w-40" />
        <Button type="submit" size="sm" variant="outline">Show</Button>
      </form>
      {!result.ok && <p role="alert" className="text-sm text-destructive">{result.error.message}</p>}
      {r && (
        <>
          <dl className="grid gap-4 rounded-lg border bg-card p-4 tabular-nums sm:grid-cols-4">
            {[["Sales (₹)", money(r.totals.sales)], ["Cost (₹)", money(r.totals.cost)], ["Profit (₹)", money(r.totals.profit)], ["Margin", `${r.totals.marginPercent}%`]].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {r.totals.leftOut > 0 && (
            <p className="text-sm text-warning">
              {r.totals.leftOut} of {r.totals.invoices} {r.totals.invoices === 1 ? "invoice is" : "invoices are"} left out: no saved cost.
            </p>
          )}
          {r.byItem.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sales with a saved cost in this period.</p>
          ) : (
            <>
              <Figures title="By month" first="Month" rows={r.byMonth.map((m) => ({ ...m, key: m.month, name: monthText(m.month) }))} />
              <Figures title="By item" first="Item" quantity rows={r.byItem.map((i) => ({ ...i, key: i.itemId, name: <TextLink href={`/items/${i.itemId}`}>{i.itemName}</TextLink> }))} />
              <Figures title="By customer" first="Customer" rows={r.byCustomer.map((c) => ({ ...c, key: c.contactId, name: <Link href={`/contacts/${c.contactId}`} className="text-primary hover:underline">{c.customer}</Link> }))} />
            </>
          )}
        </>
      )}
    </div>
  );
}
