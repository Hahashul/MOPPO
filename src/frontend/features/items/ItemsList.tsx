import Link from "next/link";
import { Package, Plus } from "lucide-react";
import { deleteItemAction, setItemActiveAction } from "@/backend/modules/items/actions";
import { Button } from "@/frontend/components/ui/button";
import { RecordRowMenu } from "@/frontend/components/moppo/record-actions";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters, NoMatches } from "@/frontend/components/moppo/list-filters";
import { DEFAULT_SORT, listHref, type SortKey } from "@/frontend/components/moppo/list-sort";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { customCell } from "@/frontend/features/custom-fields/custom-cell";
import type { CustomFieldDef } from "@/frontend/features/custom-fields/defs";
import { formatMoney } from "./format";
import { StockMarker } from "./StockMarker";

type Item = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  salePrice: { toString(): string };
  costPrice: { toString(): string } | null; // null: the person may not see costs
  reorderLevel: { toString(): string };
  onHand: string;
  isActive: boolean;
  kind: { name: string; tracksStock: boolean };
  customFields: unknown;
};

type Props = {
  items: Item[];
  total: number;
  page: number;
  pageCount: number;
  fields: CustomFieldDef[];
  kinds: { id: string; name: string }[];
  canManage: boolean;
  filters: { q: string; kind: string; status: string; sort: SortKey };
};

export function ItemsList({ items, total, page, pageCount, fields, kinds, canManage, filters }: Props) {
  const { q, kind, status, sort } = filters;
  const params = { q, kind, status: status === "active" ? "" : status, sort: sort === DEFAULT_SORT ? "" : sort };
  const filtered = Boolean(q || kind || status !== "active");
  const addButton = (
    <Button nativeButton={false} render={<Link href="/items/new" />}>
      <Plus className="size-4" /> Add item
    </Button>
  );

  const columns: RecordColumn<Item>[] = [
    { key: "name", header: "Name", primary: true, cell: (i) => i.name },
    { key: "sku", header: "SKU", hideOnMobile: true, cell: (i) => <span className="font-mono">{i.sku}</span> },
    { key: "kind", header: "Type", hideOnMobile: true, cell: (i) => i.kind.name },
    { key: "unit", header: "Unit", hideOnMobile: true, cell: (i) => i.unit },
    ...fields
      .filter((f) => f.showInList)
      .map((f) => ({ key: `cf-${f.key}`, header: f.label, hideOnMobile: true, cell: (i: Item) => customCell(f, i.customFields) })),
    { key: "salePrice", header: "Selling price", align: "right", cell: (i) => formatMoney(i.salePrice) },
    ...(canManage
      ? [{ key: "costPrice", header: "Cost price", align: "right" as const, hideOnMobile: true, cell: (i: Item) => formatMoney(i.costPrice!) }]
      : []),
    {
      key: "onHand",
      header: "On hand",
      align: "right",
      cell: (i) => (
        <>
          {i.kind.tracksStock && <StockMarker item={i} className="mr-2" />}
          {i.kind.tracksStock ? <TextLink href={`/stock/${i.id}`}>{i.onHand}</TextLink> : i.onHand}
        </>
      ),
    },
    ...(status === "all"
      ? [{ key: "status", header: "Status", hideOnMobile: true, cell: (i: Item) => (i.isActive ? null : <span className="text-muted-foreground">Archived</span>) }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Items" action={total > 0 || filtered ? addButton : undefined} />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <ListFilters
          q={q}
          searchLabel="Search name, SKU or HSN"
          filter={{
            param: "kind",
            value: kind,
            label: "Filter by item type",
            allLabel: "All types",
            options: kinds.map((k) => ({ value: k.id, label: k.name })),
          }}
          status={status}
          sort={sort}
          count={`${total} ${total === 1 ? "item" : "items"}`}
        />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={items}
            getKey={(i) => i.id}
            rowHref={(i) => `/items/${i.id}`}
            menu={(i) => (
              <RecordRowMenu
                id={i.id}
                name={i.name}
                noun="item"
                isActive={i.isActive}
                action={setItemActiveAction}
                deleteAction={deleteItemAction}
                editHref={`/items/${i.id}/edit`}
                canManage={canManage}
              />
            )}
            empty={
              q ? (
                <NoMatches search={q} href={listHref("/items", { ...params, q: "" })} />
              ) : filtered ? (
                <EmptyState
                  icon={Package}
                  title="No items match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/items" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={Package} title="No items yet" description="Add your first item." action={addButton} />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager
        basePath="/items"
        params={params}
        page={page}
        pageCount={pageCount}
      />
    </div>
  );
}
