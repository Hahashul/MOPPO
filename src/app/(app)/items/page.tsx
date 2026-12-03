import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listFields } from "@/backend/modules/custom-fields/service";
import { listKinds } from "@/backend/modules/item-setup/service";
import { listItems } from "@/backend/modules/items/service";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";
import { ItemsList } from "@/frontend/features/items/ItemsList";

type SearchParams = Promise<{ q?: string; kind?: string; status?: string; page?: string }>;

export default async function ItemsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const q = sp.q ?? "";
  const kind = sp.kind ?? "";
  const status = sp.status === "archived" || sp.status === "all" ? sp.status : "active";

  const [result, kinds, fields] = await Promise.all([
    listItems(session.companyId, { q, kindId: kind, status, page: Number(sp.page) || 1 }),
    listKinds(session.companyId, { includeHidden: true }),
    listFields(session.companyId, "ITEM"),
  ]);

  return (
    <ItemsList
      items={result.items}
      total={result.total}
      page={result.page}
      pageCount={result.pageCount}
      fields={toFieldDefs(fields)}
      kinds={kinds.map((k) => ({ id: k.id, name: k.name }))}
      canArchive={session.role !== "STAFF"}
      filters={{ q, kind, status }}
    />
  );
}
