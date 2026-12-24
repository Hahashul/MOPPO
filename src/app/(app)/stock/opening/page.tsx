import Link from "next/link";
import { redirect } from "next/navigation";
import { LockIcon } from "lucide-react";
import { listStockAction } from "@/backend/modules/stock/actions";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { DEFAULT_SORT, listHref, toSortKey } from "@/frontend/components/moppo/list-sort";
import { OpeningStock } from "@/frontend/features/stock/OpeningStock";

type SearchParams = Promise<{ q?: string; sort?: string; page?: string }>;

export const metadata = { title: "Opening stock" };

export default async function OpeningStockPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = sp.q ?? "";
  const sort = toSortKey(sp.sort);

  const res = await listStockAction({ q, sort, status: "active", openingMissing: true, page: Number(sp.page) || 1 });
  if (!res.ok) throw new Error(res.error.message);
  if (!res.data.can.opening) {
    // Staff can read and adjust stock, but opening stock is for an owner or admin.
    return (
      <div className="space-y-6">
        <PageHeader title="Opening stock" />
        <div className="rounded-lg border bg-card">
          <EmptyState
            icon={LockIcon}
            title="Only an owner or admin can enter opening stock."
            action={
              <Button variant="outline" nativeButton={false} render={<Link href="/stock" />}>
                Go to stock
              </Button>
            }
          />
        </div>
      </div>
    );
  }
  // A page past the end (old link, or its rows were just saved): show the last page instead.
  const { page, pageCount } = res.data;
  if (page > pageCount) {
    redirect(listHref("/stock/opening", { q, sort: sort === DEFAULT_SORT ? "" : sort, page: pageCount > 1 ? String(pageCount) : "" }));
  }

  return <OpeningStock list={res.data} filters={{ q, sort }} />;
}
