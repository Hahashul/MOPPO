import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listKinds } from "@/backend/modules/item-setup/service";
import { listStockAction } from "@/backend/modules/stock/actions";
import { DEFAULT_SORT, listHref, toStockSortKey } from "@/frontend/components/moppo/list-sort";
import { StockCount } from "@/frontend/features/stock/StockCount";

type SearchParams = Promise<{ q?: string; kind?: string; sort?: string; page?: string }>;

export const metadata = { title: "Stock count" };

export default async function StockCountPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const q = sp.q ?? "";
  const kind = sp.kind ?? "";
  const sort = toStockSortKey(sp.sort);
  const [res, kinds] = await Promise.all([
    listStockAction({ q, kindId: kind || undefined, sort, status: "active", page: Number(sp.page) || 1 }),
    listKinds(session.companyId, { includeHidden: true }),
  ]);
  if (!res.ok) throw new Error(res.error.message);
  // A page past the end (old link): show the last page instead.
  const { page, pageCount } = res.data;
  if (page > pageCount) {
    redirect(listHref("/stock/count", { q, kind, sort: sort === DEFAULT_SORT ? "" : sort, page: pageCount > 1 ? String(pageCount) : "" }));
  }

  return (
    <StockCount
      list={res.data}
      kinds={kinds.filter((k) => k.tracksStock).map((k) => ({ id: k.id, name: k.name }))}
      filters={{ q, kind, sort }}
    />
  );
}
