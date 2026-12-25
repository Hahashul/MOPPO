import Link from "next/link";
import { Factory, Plus } from "lucide-react";
import type { OrderList } from "@/backend/modules/production/schema";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { formatDay } from "@/frontend/features/stock/format";
import { ProductionTabs } from "./common";
import { qty } from "./format";
import { StatusChip } from "./StatusChip";

type Row = OrderList["items"][number];

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "DRAFT", label: "Draft" },
  { value: "PART_DONE", label: "Part done" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "DISCARDED", label: "Discarded" },
];

// Part done and closed orders say how far they got.
const made = (r: Row) =>
  r.status === "PART_DONE" || (r.status === "COMPLETED" && qty(r.madeQuantity) !== qty(r.quantity)) ? `${qty(r.madeQuantity)} of ${qty(r.quantity)} ${r.unit}` : `${qty(r.quantity)} ${r.unit}`;

const columns: RecordColumn<Row>[] = [
  { key: "item", header: "Item made", primary: true, cell: (r) => <><span className="block max-w-36 truncate sm:max-w-xs">{r.outputItemName}</span><span className="block text-xs font-normal text-muted-foreground sm:hidden">{[r.number, made(r)].filter(Boolean).join(" · ")}</span></> },
  { key: "number", header: "Number", hideOnMobile: true, cell: (r) => r.number ?? "—" },
  { key: "quantity", header: "Quantity", align: "right", hideOnMobile: true, cell: made },
  { key: "status", header: "Status", cell: (r) => <StatusChip status={r.status} discarded={r.status === "CANCELLED" && !r.number} /> },
  { key: "date", header: "Date", hideOnMobile: true, cell: (r) => <span className="text-muted-foreground">{formatDay(r.completedAt ?? r.createdAt)}</span> },
];

const addOrder = (
  <Button nativeButton={false} render={<Link href="/production/orders/new" />}>
    <Plus className="size-4" /> Add order
  </Button>
);

export function OrdersList({ list, q, status }: { list: OrderList; q: string; status: string }) {
  const { items, total, page, pageSize } = list;
  const filtered = Boolean(q || status !== "all");
  return (
    <div className="space-y-6">
      <PageHeader title="Production" caption="Orders make items from their recipe and take the parts out of stock." action={total > 0 || filtered ? addOrder : undefined} />
      <ProductionTabs />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <ListFilters
          q={q}
          searchLabel="Search item or number"
          tabs={{ param: "status", value: status, label: "Status", options: STATUS_TABS }}
          sort=""
          sorts={[]}
          defaultSort=""
          count={`${total} ${total === 1 ? "order" : "orders"}`}
        />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={items}
            getKey={(r) => r.id}
            rowHref={(r) => `/production/orders/${r.id}`}
            empty={
              filtered ? (
                <EmptyState
                  icon={Factory}
                  title="No orders match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/production/orders" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={Factory} title="No orders yet" description="Start an order from a recipe. Nothing leaves stock until you complete it." action={addOrder} />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/production/orders" params={{ q, status: status === "all" ? "" : status }} page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} />
    </div>
  );
}
