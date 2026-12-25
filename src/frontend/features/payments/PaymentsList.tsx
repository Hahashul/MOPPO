import Link from "next/link";
import { BanknoteIcon, Plus } from "lucide-react";
import type { PaymentList, PaymentRow } from "@/backend/modules/payments/schema";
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
import { DIRECTION, modeLabel } from "./labels";
import { PaymentFilters, type PaymentFilterValues } from "./PaymentFilters";

type Props = { list: PaymentList; filters: PaymentFilterValues; contact: { id: string; name: string } | null; manager: boolean };

const columnsFor = (who: string): RecordColumn<PaymentRow>[] => [
  { key: "number", header: "Number", primary: true, cell: (r) => (r.isRefund ? `${r.number} · Refund` : r.number) },
  {
    key: "contact",
    header: who,
    cell: (r) => (
      <TextLink href={`/contacts/${r.contactId}`} className="max-w-36 truncate sm:max-w-xs">
        {r.contactName}
      </TextLink>
    ),
  },
  { key: "paidOn", header: "Date", cell: (r) => formatDay(r.paidOn) },
  { key: "mode", header: "Mode", hideOnMobile: true, cell: (r) => modeLabel(r.mode) },
  {
    key: "amount",
    header: "Amount",
    align: "right",
    cell: (r) => (
      <>
        <span className="block">{formatMoney(r.amount)}</span>
        {r.status === "CANCELLED" && <Badge className="text-muted-foreground">Cancelled</Badge>}
      </>
    ),
  },
  { key: "left", header: "Not yet matched", align: "right", hideOnMobile: true, cell: (r) => (r.status === "CANCELLED" ? "—" : formatMoney(r.onAccount)) },
];

export function PaymentsList({ list, filters, contact, manager }: Props) {
  const { rows, total, page, pageCount } = list;
  const d = DIRECTION[filters.direction];
  const params = { ...filters, direction: filters.direction === "RECEIVED" ? "" : filters.direction, sort: filters.sort === "newest" ? "" : filters.sort };
  const filtered = Boolean(filters.q || filters.contact || filters.from || filters.to || filters.noAccount);
  const record = (
    <Button nativeButton={false} render={<Link href={`/payments/new?direction=${d.path}`} />}>
      <Plus className="size-4" /> {d.record}
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Payments" caption={manager ? "Money received from customers and paid to suppliers." : "Money received from customers."} action={record} />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <PaymentFilters filters={filters} contact={contact} manager={manager} count={`${total} ${total === 1 ? d.noun : `${d.noun}s`}`} />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columnsFor(d.who).length} />}>
          <RecordTable
            columns={columnsFor(d.who)}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/payments/${r.id}`}
            empty={
              filtered ? (
                <EmptyState
                  icon={BanknoteIcon}
                  title={`No ${d.noun}s match these filters.`}
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href={`/payments${filters.direction === "PAID" ? "?direction=PAID" : ""}`} />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : filters.direction === "RECEIVED" ? (
                <EmptyState icon={BanknoteIcon} title="No receipts yet" description="Record money when a customer pays you." action={record} />
              ) : (
                <EmptyState icon={BanknoteIcon} title="No payments yet" description="Record money when you pay a supplier." action={record} />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/payments" params={params} page={page} pageCount={pageCount} />
    </div>
  );
}
