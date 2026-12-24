import Link from "next/link";
import { FileOutput, Plus } from "lucide-react";
import type { SaleList, SaleRow } from "@/backend/modules/sales/schema";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { OverdueBadge } from "./OverdueBadge";
import { SaleFilters, type SaleFilterValues } from "./SaleFilters";
import { SaleRowMenu } from "./SaleRowMenu";
import { StatusChip } from "./StatusChip";

type Props = {
  list: SaleList;
  filters: SaleFilterValues;
  customer: { id: string; name: string } | null;
};

const columns: RecordColumn<SaleRow>[] = [
  { key: "number", header: "Number", primary: true, cell: (r) => r.number ?? "Draft" },
  {
    key: "buyer",
    header: "Customer",
    cell: (r) => (
      <TextLink href={`/contacts/${r.contactId}`} className="max-w-36 truncate sm:max-w-xs">
        {r.buyerName}
      </TextLink>
    ),
  },
  { key: "invoiceDate", header: "Date", hideOnMobile: true, cell: (r) => formatDay(r.invoiceDate) },
  { key: "total", header: "Total", align: "right", cell: (r) => formatMoney(r.total) },
  {
    key: "status",
    header: "Status",
    cell: (r) => (
      <span className="inline-flex flex-wrap items-center gap-1">
        <StatusChip status={r.status} />
        {r.overdue && <OverdueBadge />}
      </span>
    ),
  },
];

const addInvoice = (
  <Button nativeButton={false} render={<Link href="/sales/new" />}>
    <Plus className="size-4" /> New invoice
  </Button>
);

export function SalesList({ list, filters, customer }: Props) {
  const { rows, total, page, pageCount } = list;
  const params = {
    ...filters,
    status: filters.status === "all" ? "" : filters.status,
    sort: filters.sort === "newest" ? "" : filters.sort,
  };
  const filtered = Boolean(params.q || params.status || params.customer || params.from || params.to || params.due || params.mine);

  return (
    <div className="space-y-6">
      <PageHeader title="Sales" caption="Invoices to your customers." action={total > 0 || filtered ? addInvoice : undefined} />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <SaleFilters filters={filters} customer={customer} count={`${total} ${total === 1 ? "invoice" : "invoices"}`} />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/sales/${r.id}`}
            menu={(r) => <SaleRowMenu row={r} />}
            empty={
              filtered ? (
                <EmptyState
                  icon={FileOutput}
                  title="No invoices match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/sales" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={FileOutput} title="No invoices yet" description="Make an invoice for a customer to take its stock out and charge GST." action={addInvoice} />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/sales" params={params} page={page} pageCount={pageCount} />
    </div>
  );
}
