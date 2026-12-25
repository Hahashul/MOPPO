import Link from "next/link";
import { FileOutput, Plus } from "lucide-react";
import type { SaleList, SaleRow } from "@/backend/modules/sales/schema";
import { Badge } from "@/frontend/components/ui/badge";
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
  /** Owner or admin: may return or correct an issued invoice. */
  canCorrect: boolean;
};

const PAYMENT: Record<NonNullable<SaleRow["payment"]>, [label: string, tone: string]> = {
  paid: ["Paid", "text-success"],
  part: ["Part paid", "text-foreground"],
  credited: ["Credited", "text-muted-foreground"],
  unpaid: ["Unpaid", "text-muted-foreground"],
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
      <span className="inline-flex flex-wrap items-center gap-1 max-sm:flex-col max-sm:items-start">
        <StatusChip status={r.status} discarded={r.status === "CANCELLED" && !r.number} />
        {r.payment && <Badge className={PAYMENT[r.payment][1]}>{PAYMENT[r.payment][0]}</Badge>}
        {r.overdue && <OverdueBadge />}
      </span>
    ),
  },
];

// The overdue view also says who to ring and how late they are.
const lateColumns: RecordColumn<SaleRow>[] = [
  ...columns,
  { key: "phone", header: "Phone", cell: (r) => r.buyerPhone ?? "—" },
  { key: "daysLate", header: "Days late", align: "right", cell: (r) => r.daysLate },
];

const addInvoice = (
  <Button nativeButton={false} render={<Link href="/sales/new" />}>
    <Plus className="size-4" /> New invoice
  </Button>
);

export function SalesList({ list, filters, customer, canCorrect }: Props) {
  const { rows, total, page, pageCount } = list;
  const shown = filters.due ? lateColumns : columns;
  const params = {
    ...filters,
    status: filters.status === "all" ? "" : filters.status,
    sort: filters.sort === "newest" ? "" : filters.sort,
  };
  const filtered = Boolean(params.q || params.status || params.customer || params.from || params.to || params.due || params.mine || params.payment);

  return (
    <div className="space-y-6">
      <PageHeader title="Sales" caption="Invoices to your customers." action={total > 0 || filtered ? addInvoice : undefined} />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <SaleFilters filters={filters} customer={customer} count={`${total} ${total === 1 ? "invoice" : "invoices"}`} />
        {list.oldBalances > 0 && (
          <p className="text-sm text-muted-foreground">
            Old balances also overdue, not listed here: {list.oldBalances}. See them on the contact&apos;s page.
          </p>
        )}
        <ReloadArea skeleton={<RecordTableSkeleton columns={shown.length} />}>
          <RecordTable
            columns={shown}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/sales/${r.id}`}
            menu={(r) => <SaleRowMenu row={r} canCorrect={canCorrect} />}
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
