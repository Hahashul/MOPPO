import Link from "next/link";
import { FileInput, Plus } from "lucide-react";
import type { PurchaseList } from "@/backend/modules/purchases/schema";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { BillRowMenu } from "./BillRowMenu";
import { PurchaseFilters, type PurchaseFilterValues } from "./PurchaseFilters";
import { StatusChip } from "./StatusChip";

type Row = PurchaseList["rows"][number];

type Props = {
  list: PurchaseList;
  filters: PurchaseFilterValues;
  supplier: { id: string; name: string } | null;
};

const columns: RecordColumn<Row>[] = [
  {
    key: "number",
    header: "Number",
    primary: true,
    cell: (r) => (
      <>
        <span className="block">{r.number ?? "Draft"}</span>
        <span className="block max-w-36 truncate text-xs font-normal text-muted-foreground sm:max-w-xs">{r.billNo ? `Bill ${r.billNo}` : "No bill no. yet"}</span>
      </>
    ),
  },
  {
    key: "supplier",
    header: "Supplier",
    cell: (r) => (
      <TextLink href={`/contacts/${r.supplierId}`} className="max-w-36 truncate sm:max-w-xs">
        {r.supplierName}
      </TextLink>
    ),
  },
  { key: "billDate", header: "Bill date", hideOnMobile: true, cell: (r) => formatDay(r.billDate) },
  { key: "dueDate", header: "Due date", hideOnMobile: true, cell: (r) => r.dueDate && formatDay(r.dueDate) },
  { key: "total", header: "Total", align: "right", cell: (r) => formatMoney(r.total) },
  { key: "status", header: "Status", cell: (r) => <StatusChip status={r.status} discarded={r.status === "CANCELLED" && !r.number} /> },
];

/** A draft opens in its form, any other bill in its view. */
export const billHref = (r: Pick<Row, "id" | "status">) => (r.status === "DRAFT" ? `/purchases/${r.id}/edit` : `/purchases/${r.id}`);

const addBill = (
  <Button nativeButton={false} render={<Link href="/purchases/new" />}>
    <Plus className="size-4" /> New bill
  </Button>
);

export function PurchasesList({ list, filters, supplier }: Props) {
  const { rows, total, page, pageCount } = list;
  const params = {
    ...filters,
    status: filters.status === "all" ? "" : filters.status,
    sort: filters.sort === "newest" ? "" : filters.sort,
  };
  const filtered = Boolean(params.q || params.status || params.supplier || params.from || params.to || params.due);

  return (
    <div className="space-y-6">
      <PageHeader title="Purchases" caption="Bills from your suppliers." action={total > 0 || filtered ? addBill : undefined} />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <PurchaseFilters filters={filters} supplier={supplier} count={`${total} ${total === 1 ? "bill" : "bills"}`} />
        {list.oldBalances > 0 && (
          <p className="text-sm text-muted-foreground">
            Old balances also due, not listed here: {list.oldBalances}. See them on the contact&apos;s page.
          </p>
        )}
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={billHref}
            menu={(r) => <BillRowMenu row={r} canCancel={list.can.cancel} />}
            empty={
              filtered ? (
                <EmptyState
                  icon={FileInput}
                  title="No bills match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/purchases" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={FileInput}
                  title="No bills yet"
                  description="Enter a supplier's bill to put its stock on hand and set item costs."
                  action={addBill}
                />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/purchases" params={params} page={page} pageCount={pageCount} />
    </div>
  );
}
