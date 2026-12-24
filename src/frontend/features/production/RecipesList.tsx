import Link from "next/link";
import { BookOpenText, Plus } from "lucide-react";
import type { RecipeList } from "@/backend/modules/production/schema";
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
import { RecipeRowMenu } from "./RecipeActions";

type Row = RecipeList["items"][number];

const addRecipe = (
  <Button nativeButton={false} render={<Link href="/production/recipes/new" />}>
    <Plus className="size-4" /> Add recipe
  </Button>
);

export function RecipesList({ list, q, status, canArchive }: { list: RecipeList; q: string; status: string; canArchive: boolean }) {
  const { items, total, page, pageSize } = list;
  const filtered = Boolean(q || status !== "active");
  const columns: RecordColumn<Row>[] = [
    {
      key: "item",
      header: "Item made",
      primary: true,
      cell: (r) => (
        <>
          <span className="block max-w-36 truncate sm:max-w-xs">{r.outputItemName}</span>
          {!r.isActive && status === "all" && <span className="block text-xs font-normal text-muted-foreground">Archived</span>}
        </>
      ),
    },
    { key: "makes", header: "Makes", align: "right", cell: (r) => `${qty(r.outputQuantity)} ${r.unit}` },
    { key: "parts", header: "Parts", align: "right", hideOnMobile: true, cell: (r) => r.lineCount },
    { key: "changed", header: "Changed", hideOnMobile: true, cell: (r) => <span className="text-muted-foreground">{formatDay(r.updatedAt)}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Production" caption="Recipes list the parts that go into each item you make." action={total > 0 || filtered ? addRecipe : undefined} />
      <ProductionTabs />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <ListFilters q={q} searchLabel="Search item made" status={status} sort="" sorts={[]} defaultSort="" count={`${total} ${total === 1 ? "recipe" : "recipes"}`} />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={items}
            getKey={(r) => r.id}
            rowHref={(r) => `/production/recipes/${r.id}/edit`}
            menu={(r) => <RecipeRowMenu row={r} canArchive={canArchive} />}
            empty={
              filtered ? (
                <EmptyState
                  icon={BookOpenText}
                  title="No recipes match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/production/recipes" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={BookOpenText} title="No recipes yet" description="A recipe lists the parts that go into one item you make." action={addRecipe} />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/production/recipes" params={{ q, status: status === "active" ? "" : status }} page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} />
    </div>
  );
}
