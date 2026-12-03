import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listItems } from "@/backend/modules/items/service";
import { listKinds } from "@/backend/modules/item-setup/service";
import { ItemsFilters } from "@/frontend/features/items/ItemsFilters";
import { ItemArchiveButton } from "@/frontend/features/items/ItemArchiveButton";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";
import { DataTable, type DataTableColumn } from "@/frontend/components/ui/moppo/data-table";
import { EmptyState } from "@/frontend/components/ui/moppo/empty-state";
import { Button } from "@/frontend/components/ui/button";
import { Badge } from "@/frontend/components/ui/badge";

type SearchParams = Promise<{
  q?: string;
  kind?: string;
  status?: string;
  page?: string;
}>;

function formatMoney(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "₹0.00";
  return `₹${n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function statusBadge(isActive: boolean) {
  return (
    <Badge variant={isActive ? "default" : "secondary"}>
      {isActive ? "Active" : "Archived"}
    </Badge>
  );
}

type ItemRow = {
  id: string;
  sku: string;
  name: string;
  kind: React.ReactNode;
  unit: string;
  salePrice: string;
  costPrice: string;
  status: React.ReactNode;
  actions?: React.ReactNode;
} & Record<string, unknown>;

export default async function ItemsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const q = sp.q ?? "";
  const kind = sp.kind ?? "";
  const status = sp.status === "archived" ? "archived" : "active";
  const canArchive = session.role !== "STAFF";

  const [result, kinds] = await Promise.all([
    listItems(session.companyId, {
      q,
      kindId: kind,
      status,
      page: Number(sp.page) || 1,
    }),
    listKinds(session.companyId, { includeHidden: true }),
  ]);

  const filterKinds = kinds.map((k) => ({ id: k.id, name: k.name }));

  const columns: DataTableColumn[] = [
    { key: "sku", header: "SKU" },
    { key: "name", header: "Name", linkRow: true },
    { key: "kind", header: "Type" },
    { key: "unit", header: "Unit" },
    { key: "salePrice", header: "Selling price", align: "right" },
    { key: "costPrice", header: "Cost price", align: "right" },
    { key: "status", header: "Status" },
  ];
  if (canArchive) columns.push({ key: "actions", header: "Actions" });

  const rows: ItemRow[] = result.items.map((item) => ({
    id: item.id,
    sku: item.sku,
    name: item.name,
    kind: <Badge variant="secondary">{item.kind.name}</Badge>,
    unit: item.unit,
    salePrice: formatMoney(item.salePrice),
    costPrice: formatMoney(item.costPrice),
    status: statusBadge(item.isActive),
    ...(canArchive
      ? {
          actions: (
            <ItemArchiveButton
              id={item.id}
              name={item.name}
              isActive={item.isActive}
            />
          ),
        }
      : {}),
    href: `/items/${item.id}`,
  }));

  function pageHref(page: number) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (kind) params.set("kind", kind);
    if (status !== "active") params.set("status", status);
    params.set("page", String(page));
    return `/items?${params.toString()}`;
  }

  const filtered = Boolean(q || kind || status === "archived");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Items"
        caption={`${result.total} ${status === "archived" ? "archived" : "active"} ${
          result.total === 1 ? "item" : "items"
        }`}
        action={
          <Button
            nativeButton={false}
            render={<Link href="/items/new" />}
            className="w-full sm:w-auto"
          >
            + Add item
          </Button>
        }
      />

      <ItemsFilters q={q} kind={kind} status={status} kinds={filterKinds} />

      {result.items.length === 0 ? (
        <EmptyState
          title={
            filtered
              ? "No items match your search."
              : "No items yet. Add your first item."
          }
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

      {result.pageCount > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Page {result.page} of {result.pageCount}
          </span>
          <div className="flex gap-2">
            {result.page > 1 && (
              <Button
                variant="ghost"
                nativeButton={false}
                render={<Link href={pageHref(result.page - 1)} />}
              >
                Previous
              </Button>
            )}
            {result.page < result.pageCount && (
              <Button
                variant="ghost"
                nativeButton={false}
                render={<Link href={pageHref(result.page + 1)} />}
              >
                Next
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
