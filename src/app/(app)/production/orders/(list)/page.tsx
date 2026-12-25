import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listOrdersAction } from "@/backend/modules/production/actions";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { OrdersList } from "@/frontend/features/production/OrdersList";

type SearchParams = Promise<{ q?: string; status?: string; page?: string }>;

export const metadata = { title: "Production" };

export default async function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const status = sp.status === "DRAFT" || sp.status === "PART_DONE" || sp.status === "COMPLETED" || sp.status === "CANCELLED" || sp.status === "DISCARDED" ? sp.status : "all";
  const q = sp.q ?? "";
  const result = await listOrdersAction({ q, status, page: Number(sp.page) || 1 });
  if (!result.ok) throw new Error(result.error.message);
  const { page, total, pageSize } = result.data;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // A page past the end (old link, rows gone): show the last page instead.
  if (page > pageCount) {
    redirect(listHref("/production/orders", { q, status: status === "all" ? "" : status, page: pageCount > 1 ? String(pageCount) : "" }));
  }

  return <OrdersList list={result.data} q={q} status={status} />;
}
