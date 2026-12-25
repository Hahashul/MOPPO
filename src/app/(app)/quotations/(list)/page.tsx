import { redirect } from "next/navigation";
import { listQuotationsAction } from "@/backend/modules/quotations/actions";
import { QUOTATION_STATUSES } from "@/backend/modules/quotations/schema";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { QuotationsList } from "@/frontend/features/quotations/QuotationsList";

type SearchParams = Promise<{ q?: string; status?: string; page?: string }>;

export const metadata = { title: "Quotations" };

export default async function QuotationsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = sp.q ?? "";
  const status = [...QUOTATION_STATUSES, "expired" as const].find((s) => s === sp.status) ?? "all";

  const result = await listQuotationsAction({ q, status, page: Number(sp.page) || 1 });
  if (!result.ok) throw new Error(result.error.message);
  // A page past the end (old link, rows gone): show the last page instead.
  const { page, total, pageSize } = result.data;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (page > pageCount) redirect(listHref("/quotations", { q, status: status === "all" ? "" : status, page: pageCount > 1 ? String(pageCount) : "" }));

  return <QuotationsList list={result.data} q={q} status={status} />;
}
