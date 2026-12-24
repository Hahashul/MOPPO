import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { canSeeCosts } from "@/backend/lib/authorize";
import { DEFAULT_SORT, listHref, toSortKey } from "@/frontend/components/moppo/list-sort";
import { listFields } from "@/backend/modules/custom-fields/service";
import { listKinds } from "@/backend/modules/item-setup/service";
import { listItems } from "@/backend/modules/items/service";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";
import { ItemsList } from "@/frontend/features/items/ItemsList";

type SearchParams = Promise<{ q?: string; kind?: string; status?: string; sort?: string; page?: string }>;

export const metadata = { title: "Items" };

export default async function ItemsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const q = sp.q ?? "";
  const kind = sp.kind ?? "";
  const status = sp.status === "archived" || sp.status === "all" ? sp.status : "active";
  const sort = toSortKey(sp.sort);

  const [result, kinds, fields] = await Promise.all([
    listItems(session.companyId, { q, kindId: kind, status, sort, page: Number(sp.page) || 1 }, canSeeCosts(session.role)),
    listKinds(session.companyId, { includeHidden: true }),
    listFields(session.companyId, "ITEM"),
  ]);
  // A page past the end (old link, rows gone): show the last page instead.
  if (result.page > result.pageCount) {
    redirect(
      listHref("/items", {
        q,
        kind,
        status: status === "active" ? "" : status,
        sort: sort === DEFAULT_SORT ? "" : sort,
        page: result.pageCount > 1 ? String(result.pageCount) : "",
      })
    );
  }

  return (
    <ItemsList
      items={result.items}
      total={result.total}
      page={result.page}
      pageCount={result.pageCount}
      fields={toFieldDefs(fields)}
      kinds={kinds.map((k) => ({ id: k.id, name: k.name }))}
      canManage={session.role !== "STAFF"}
      filters={{ q, kind, status, sort }}
    />
  );
}
