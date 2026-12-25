import Link from "next/link";
import { Plus, Warehouse } from "lucide-react";
import type { StockList as StockListData } from "@/backend/modules/stock/schema";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters, NoMatches } from "@/frontend/components/moppo/list-filters";
import { DEFAULT_SORT, listHref, STOCK_SORTS, type StockSortKey } from "@/frontend/components/moppo/list-sort";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { StockMarker } from "@/frontend/features/items/StockMarker";
import { AdjustStockButton } from "./AdjustStock";
import { formatDay } from "./format";

type Row = StockListData["rows"][number];

type Props = {
  list: StockListData;
  kinds: { id: string; name: string }[];
  filters: { q: string; kind: string; stock: string; status: string; sort: StockSortKey };
};

const STOCK_LEVELS = [
  { value: "all", label: "All" },
  { value: "low", label: "Low" },
  { value: "out", label: "Out of stock" },
];

export function StockList({ list, kinds, filters }: Props) {
  const { q, kind, stock, status, sort } = filters;
  const { rows, total, page, pageCount } = list;
  const params = {
    q,
    kind,
    stock: stock === "all" ? "" : stock,
    status: status === "active" ? "" : status,
    sort: sort === DEFAULT_SORT ? "" : sort,
  };
  const filtered = Boolean(q || kind || stock !== "all" || status !== "active");

  const columns: RecordColumn<Row>[] = [
    {
      key: "name",
      header: "Name",
      primary: true,
      cell: (r) => (
        <>
          <span className="block">{r.name}</span>
          <span className="block font-mono text-xs font-normal text-muted-foreground">{r.sku}</span>
        </>
      ),
    },
    { key: "kind", header: "Type", hideOnMobile: true, cell: (r) => r.kind.name },
    { key: "onHand", header: "On hand", align: "right", cell: (r) => `${r.onHand} ${r.unit}` },
    { key: "reorder", header: "Reorder level", align: "right", hideOnMobile: true, cell: (r) => `${r.reorderLevel} ${r.unit}` },
    {
      key: "status",
      header: "Status",
      hideOnMobile: true,
      cell: (r) => (
        <span className="flex gap-2">
          <StockMarker item={r} />
          {!r.isActive && <span className="text-muted-foreground">Archived</span>}
        </span>
      ),
    },
    { key: "last", header: "Last movement", hideOnMobile: true, cell: (r) => (r.lastMovementAt ? formatDay(r.lastMovementAt) : null) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock"
        action={
          total > 0 || filtered ? (
            <>
              <AdjustStockButton />
              <Button variant="outline" nativeButton={false} render={<Link href="/stock/count" />}>
                Stock count
              </Button>
              {list.can.opening && (
                <Button variant="outline" nativeButton={false} render={<Link href="/stock/opening" />}>
                  Opening stock
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <ListFilters
          q={q}
          searchLabel="Search name or SKU"
          filter={{
            param: "kind",
            value: kind,
            label: "Filter by item type",
            allLabel: "All types",
            options: kinds.map((k) => ({ value: k.id, label: k.name })),
          }}
          tabs={{ param: "stock", value: stock, label: "Stock level", options: STOCK_LEVELS }}
          status={status}
          sort={sort}
          sorts={STOCK_SORTS}
          count={`${total} ${total === 1 ? "item" : "items"} tracked`}
        />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/stock/${r.id}`}
            empty={
              q ? (
                <NoMatches search={q} href={listHref("/stock", { ...params, q: "" })} />
              ) : filtered ? (
                <EmptyState
                  icon={Warehouse}
                  title="No items match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/stock" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Warehouse}
                  title="No stock items yet."
                  description="Items whose type tracks stock appear here."
                  action={
                    <Button nativeButton={false} render={<Link href="/items/new" />}>
                      <Plus className="size-4" /> Add item
                    </Button>
                  }
                />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/stock" params={params} page={page} pageCount={pageCount} />
    </div>
  );
}
