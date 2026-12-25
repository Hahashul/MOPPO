import { redirect } from "next/navigation";
import { listPurchaseOrdersAction } from "@/backend/modules/purchase-orders/actions";
import { PO_STATUSES } from "@/backend/modules/purchase-orders/schema";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { OrdersList } from "@/frontend/features/purchase-orders/OrdersList";
import { managerOnly } from "../../purchases/manager-only";

type SearchParams = Promise<{ q?: string; status?: string; page?: string }>;

export const metadata = { title: "Purchase orders" };

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: SearchParams }) {
  await managerOnly();
  const sp = await searchParams;
  const q = sp.q ?? "";
  const status = [...PO_STATUSES, "late" as const].find((s) => s === sp.status) ?? "all";

  const result = await listPurchaseOrdersAction({ q, status, page: Number(sp.page) || 1 });
  if (!result.ok) throw new Error(result.error.message);
  // A page past the end (old link, rows gone): show the last page instead.
  const { page, total, pageSize } = result.data;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (page > pageCount) redirect(listHref("/purchase-orders", { q, status: status === "all" ? "" : status, page: pageCount > 1 ? String(pageCount) : "" }));

  return <OrdersList list={result.data} q={q} status={status} />;
}
