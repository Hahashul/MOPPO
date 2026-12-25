import Link from "next/link";
import type { PurchaseList } from "@/backend/modules/purchases/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { billHref } from "./PurchasesList";
import { StatusChip } from "./StatusChip";

/** The bills card on a supplier's contact page: the newest page of bills, the rest in Purchases. */
export function SupplierBills({ supplierId, bills }: { supplierId: string; bills: PurchaseList }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bills</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {bills.rows.length === 0 ? (
          <p className="text-muted-foreground">No bills yet.</p>
        ) : (
          <ul className="divide-y">
            {bills.rows.map((r) => (
              <li key={r.id}>
                <Link href={billHref(r)} className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.billNo ? `Bill ${r.billNo}` : "No bill no. yet"}</span>
                    <span className="block text-xs text-muted-foreground">{[r.number, formatDay(r.billDate)].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                    <span className="tabular-nums">{formatMoney(r.total)}</span>
                    {/* A fixed width keeps the amounts in one column. */}
                    <span className="flex justify-end sm:w-20">
                      <StatusChip status={r.status} />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {bills.total > bills.rows.length && (
          <Link href={`/purchases?${new URLSearchParams({ supplier: supplierId })}`} className="inline-block text-primary underline-offset-4 hover:underline">
            All {bills.total} bills →
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
