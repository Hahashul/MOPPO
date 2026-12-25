import { redirect } from "next/navigation";
import { listChallansAction } from "@/backend/modules/challans/actions";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { ChallansList } from "@/frontend/features/challans/ChallansList";

type SearchParams = Promise<{ q?: string; status?: string; page?: string }>;

export const metadata = { title: "Delivery challans" };

export default async function ChallansPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = sp.q ?? "";
  const status = (["OPEN", "RETURNED", "INVOICED", "CANCELLED"] as const).find((s) => s === sp.status) ?? "all";

  const result = await listChallansAction({ q, status, page: Number(sp.page) || 1 });
  if (!result.ok) throw new Error(result.error.message);
  // A page past the end (old link, rows gone): show the last page instead.
  const { page, total, pageSize } = result.data;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (page > pageCount) redirect(listHref("/challans", { q, status: status === "all" ? "" : status, page: pageCount > 1 ? String(pageCount) : "" }));

  return <ChallansList list={result.data} q={q} status={status} />;
}
