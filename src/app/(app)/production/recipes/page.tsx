import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listRecipesAction } from "@/backend/modules/production/actions";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { RecipesList } from "@/frontend/features/production/RecipesList";

type SearchParams = Promise<{ q?: string; status?: string; page?: string }>;

export const metadata = { title: "Recipes" };

export default async function RecipesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const status = sp.status === "archived" || sp.status === "all" ? sp.status : "active";
  const q = sp.q ?? "";
  const result = await listRecipesAction({ q, status: status === "archived" ? "inactive" : status, page: Number(sp.page) || 1 });
  if (!result.ok) throw new Error(result.error.message);
  const { page, total, pageSize } = result.data;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // A page past the end (old link, rows gone): show the last page instead.
  if (page > pageCount) {
    redirect(listHref("/production/recipes", { q, status: status === "active" ? "" : status, page: pageCount > 1 ? String(pageCount) : "" }));
  }

  return <RecipesList list={result.data} q={q} status={status} canArchive={session.role !== "STAFF"} />;
}
