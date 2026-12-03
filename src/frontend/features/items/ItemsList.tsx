import Link from "next/link";
import { Package, Plus } from "lucide-react";
import { setItemActiveAction } from "@/backend/modules/items/actions";
import { Button } from "@/frontend/components/ui/button";
import { RecordRowMenu } from "@/frontend/components/moppo/archive-button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { customCell } from "@/frontend/features/custom-fields/custom-cell";
import type { CustomFieldDef } from "@/frontend/features/custom-fields/defs";
import { formatMoney } from "./format";

type Item = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  salePrice: { toString(): string };
  costPrice: { toString(): string };
  isActive: boolean;
  kind: { name: string };
  customFields: unknown;
};

type Props = {
  items: Item[];
  total: number;
  page: number;
  pageCount: number;
  fields: CustomFieldDef[];
  kinds: { id: string; name: string }[];
  canArchive: boolean;
  filters: { q: string; kind: string; status: string };
};

export function ItemsList({ items, total, page, pageCount, fields, kinds, canArchive, filters }: Props) {
  const { q, kind, status } = filters;
  const filtered = Boolean(q || kind || status !== "active");
  const addButton = (
    <Button nativeButton={false} render={<Link href="/items/new" />}>
      <Plus className="size-4" /> Add item
    </Button>
  );

  const columns: RecordColumn<Item>[] = [
    { key: "name", header: "Name", primary: true, cell: (i) => i.name },
    { key: "sku", header: "SKU", cell: (i) => <span className="font-mono">{i.sku}</span> },
    { key: "kind", header: "Type", cell: (i) => i.kind.name },
    { key: "unit", header: "Unit", cell: (i) => i.unit },
    ...fields
      .filter((f) => f.showInList)
      .map((f) => ({ key: `cf-${f.key}`, header: f.label, cell: (i: Item) => customCell(f, i.customFields) })),
    { key: "salePrice", header: "Selling price", align: "right", cell: (i) => formatMoney(i.salePrice) },
    { key: "costPrice", header: "Cost price", align: "right", cell: (i) => formatMoney(i.costPrice) },
    ...(status === "all"
      ? [{ key: "status", header: "Status", cell: (i: Item) => (i.isActive ? null : <span className="text-muted-foreground">Archived</span>) }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Items" action={total > 0 || filtered ? addButton : undefined} />
      <div>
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
          count={`${total} ${total === 1 ? "item" : "items"}`}
        />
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
              editHref={`/items/${i.id}/edit`}
              canArchive={canArchive}
            />
          )}
          empty={
            filtered ? (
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
      </div>
      <ListPager
        basePath="/items"
        params={{ q, kind, status: status === "active" ? "" : status }}
        page={page}
        pageCount={pageCount}
      />
    </div>
  );
}
