import { listStockAction } from "@/backend/modules/stock/actions";
import { toSortKey } from "@/frontend/components/moppo/list-sort";
import { OpeningStock } from "@/frontend/features/stock/OpeningStock";

type SearchParams = Promise<{ q?: string; sort?: string; page?: string }>;

export default async function OpeningStockPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = sp.q ?? "";
  const sort = toSortKey(sp.sort);

  const res = await listStockAction({ q, sort, status: "active", openingMissing: true, page: Number(sp.page) || 1 });
  if (!res.ok) throw new Error(res.error.message);

  return <OpeningStock list={res.data} filters={{ q, sort }} />;
}
