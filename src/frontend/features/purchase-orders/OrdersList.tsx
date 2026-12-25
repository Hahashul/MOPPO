"use client";

import Link from "next/link";
import { ClipboardList, Plus } from "lucide-react";
import type { OrderList, OrderListRow } from "@/backend/modules/purchase-orders/schema";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { OrderStatusBadge } from "./OrderStatusBadge";

const TABS = [
  { value: "all", label: "All" },
  { value: "DRAFT", label: "Draft" },
  { value: "SENT", label: "Sent" },
  { value: "late", label: "Late" },
  { value: "CLOSED", label: "Closed" },
  { value: "CANCELLED", label: "Cancelled" },
];

const columns: RecordColumn<OrderListRow>[] = [
  { key: "number", header: "Number", primary: true, cell: (r) => r.number },
  {
    key: "supplier",
    header: "Supplier",
    cell: (r) => (
      <TextLink href={`/contacts/${r.supplierId}`} className="max-w-36 truncate sm:max-w-xs">
        {r.supplierName}
      </TextLink>
    ),
  },
  { key: "orderDate", header: "Date", hideOnMobile: true, cell: (r) => formatDay(r.orderDate) },
  { key: "expectedDate", header: "Expected", hideOnMobile: true, cell: (r) => (r.expectedDate ? formatDay(r.expectedDate) : "—") },
  { key: "total", header: "Total", align: "right", cell: (r) => formatMoney(r.total) },
  { key: "status", header: "Status", cell: (r) => <OrderStatusBadge status={r.status} late={r.late} /> },
];

const addOrder = (
  <Button nativeButton={false} render={<Link href="/purchase-orders/new" />}>
    <Plus className="size-4" /> New purchase order
  </Button>
);

export function OrdersList({ list, q, status }: { list: OrderList; q: string; status: string }) {
  const { rows, total, page, pageSize } = list;
  const params = { q, status: status === "all" ? "" : status };
  const filtered = Boolean(params.q || params.status);

  return (
    <div className="space-y-6">
      <PageHeader title="Purchase orders" caption="What you have asked suppliers to send. They change no stock or money." action={total > 0 || filtered ? addOrder : undefined} />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <ListFilters
          q={q}
          searchLabel="Search number or supplier"
          tabs={{ param: "status", value: status, label: "Status", options: TABS }}
          sort="newest"
          sorts={[]}
          defaultSort="newest"
          count={`${total} ${total === 1 ? "order" : "orders"}`}
        />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/purchase-orders/${r.id}`}
            empty={
              filtered ? (
                <EmptyState
                  icon={ClipboardList}
                  title="No purchase orders match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/purchase-orders" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={ClipboardList} title="No purchase orders yet" description="Order from a supplier, then make the bill when the goods come." action={addOrder} />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/purchase-orders" params={params} page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} />
    </div>
  );
}
