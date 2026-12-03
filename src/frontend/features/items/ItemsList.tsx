import Link from "next/link";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { DataTable, type DataTableColumn } from "@/frontend/components/moppo/data-table";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { formatCustomValue, type CustomFieldDef } from "@/frontend/features/custom-fields/defs";
import { ItemArchiveButton } from "./ItemArchiveButton";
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
  customFields?: unknown;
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
  const shownFields = fields.filter((f) => f.showInList);

  const columns: DataTableColumn[] = [
    { key: "sku", header: "SKU" },
    { key: "name", header: "Name", linkRow: true },
    { key: "kind", header: "Type" },
    { key: "unit", header: "Unit" },
    ...shownFields.map((c) => ({ key: c.key, header: c.label })),
    { key: "salePrice", header: "Selling price", align: "right" },
    { key: "costPrice", header: "Cost price", align: "right" },
    { key: "status", header: "Status" },
  ];
  if (canArchive) columns.push({ key: "actions", header: "Actions" });

  const rows = items.map((item) => {
    const custom = (item.customFields ?? {}) as Record<string, unknown>;
    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      kind: <Badge variant="secondary">{item.kind.name}</Badge>,
      unit: item.unit,
      ...Object.fromEntries(shownFields.map((f) => [f.key, formatCustomValue(f, custom[f.key])])),
      salePrice: formatMoney(item.salePrice),
      costPrice: formatMoney(item.costPrice),
      status: (
        <Badge variant={item.isActive ? "default" : "secondary"}>
          {item.isActive ? "Active" : "Archived"}
        </Badge>
      ),
      ...(canArchive
        ? {
            actions: <ItemArchiveButton id={item.id} name={item.name} isActive={item.isActive} />,
          }
        : {}),
      href: `/items/${item.id}`,
    };
  });

  const filtered = Boolean(q || kind || status === "archived");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Items"
        caption={`${total} ${status === "archived" ? "archived" : "active"} ${total === 1 ? "item" : "items"}`}
        action={
          <Button nativeButton={false} render={<Link href="/items/new" />} className="w-full sm:w-auto">
            + Add item
          </Button>
        }
      />

      <ListFilters
        q={q}
        searchLabel="Search name, SKU, HSN"
        filter={{
          param: "kind",
          value: kind,
          label: "Filter by item type",
          allLabel: "All types",
          options: kinds.map((k) => ({ value: k.id, label: k.name })),
        }}
        status={status}
      />

      {items.length === 0 ? (
        <EmptyState
          title={filtered ? "No items match your search." : "No items yet. Add your first item."}
          action={
            filtered ? undefined : (
              <Button nativeButton={false} render={<Link href="/items/new" />}>
                + Add item
              </Button>
            )
          }
        />
      ) : (
        <DataTable columns={columns} data={rows} rowKey="id" />
      )}

      <ListPager
        basePath="/items"
        params={{ q, kind, status: status === "active" ? "" : status }}
        page={page}
        pageCount={pageCount}
      />
    </div>
  );
}
