import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listKinds } from "@/backend/modules/item-setup/service";
import { listStockAction } from "@/backend/modules/stock/actions";
import { DEFAULT_SORT, listHref, toStockSortKey } from "@/frontend/components/moppo/list-sort";
import { StockList } from "@/frontend/features/stock/StockList";

type SearchParams = Promise<{ q?: string; kind?: string; stock?: string; status?: string; sort?: string; page?: string }>;

export const metadata = { title: "Stock" };

export default async function StockPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const q = sp.q ?? "";
  const kind = sp.kind ?? "";
  const stock = sp.stock === "low" || sp.stock === "out" ? sp.stock : "all";
  const status = sp.status === "archived" || sp.status === "all" ? sp.status : "active";
  const sort = toStockSortKey(sp.sort);

  const [result, kinds] = await Promise.all([
    listStockAction({ q, kindId: kind || undefined, stock, status, sort, page: Number(sp.page) || 1 }),
    listKinds(session.companyId, { includeHidden: true }),
  ]);
  if (!result.ok) throw new Error(result.error.message);
  // A page past the end (old link, rows gone): show the last page instead.
  const { page, pageCount } = result.data;
  if (page > pageCount) {
    redirect(
      listHref("/stock", {
        q,
        kind,
        stock: stock === "all" ? "" : stock,
        status: status === "active" ? "" : status,
        sort: sort === DEFAULT_SORT ? "" : sort,
        page: pageCount > 1 ? String(pageCount) : "",
      })
    );
  }

  return (
    <StockList
      list={result.data}
      kinds={kinds.filter((k) => k.tracksStock).map((k) => ({ id: k.id, name: k.name }))}
      filters={{ q, kind, stock, status, sort }}
    />
  );
}
