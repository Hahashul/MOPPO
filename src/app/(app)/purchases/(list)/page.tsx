import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { listPurchasesAction } from "@/backend/modules/purchases/actions";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { PurchasesList } from "@/frontend/features/purchases/PurchasesList";

type SearchParams = Promise<{ q?: string; status?: string; supplier?: string; from?: string; to?: string; sort?: string; page?: string; due?: string }>;

export const metadata = { title: "Purchases" };

export default async function PurchasesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role === "STAFF") redirect("/dashboard");

  const status = sp.status === "DRAFT" || sp.status === "RECEIVED" || sp.status === "CANCELLED" || sp.status === "DISCARDED" ? sp.status : "all";
  const sort = sp.sort === "oldest" || sp.sort === "total_desc" ? sp.sort : "newest";
  const due = sp.due === "overdue" || sp.due === "week" ? sp.due : undefined;
  const filters = { q: sp.q ?? "", status, supplier: sp.supplier ?? "", from: sp.from ?? "", to: sp.to ?? "", sort, due: due ?? "" };

  const [result, supplier] = await Promise.all([
    listPurchasesAction({ q: filters.q, status, sort, supplierId: filters.supplier || undefined, from: filters.from || undefined, to: filters.to || undefined, due, page: Number(sp.page) || 1 }),
    filters.supplier ? getContact(session.companyId, filters.supplier) : null,
  ]);
  if (!result.ok) throw new Error(result.error.message);
  // A page past the end (old link, rows gone): show the last page instead.
  const { page, pageCount } = result.data;
  if (page > pageCount) {
    redirect(
      listHref("/purchases", {
        ...filters,
        status: status === "all" ? "" : status,
        sort: sort === "newest" ? "" : sort,
        page: pageCount > 1 ? String(pageCount) : "",
      })
    );
  }

  return <PurchasesList list={result.data} filters={filters} supplier={supplier && { id: supplier.id, name: supplier.name }} />;
}
