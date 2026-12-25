import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { listSalesAction } from "@/backend/modules/sales/actions";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { SalesList } from "@/frontend/features/sales/SalesList";

type SearchParams = Promise<{ q?: string; status?: string; customer?: string; from?: string; to?: string; sort?: string; page?: string; due?: string; mine?: string; payment?: string }>;

export const metadata = { title: "Sales" };

export default async function SalesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const status = sp.status === "DRAFT" || sp.status === "ISSUED" || sp.status === "CANCELLED" || sp.status === "DISCARDED" ? sp.status : "all";
  const sort = sp.sort === "oldest" || sp.sort === "total_desc" ? sp.sort : "newest";
  const due = sp.due === "overdue" ? sp.due : undefined;
  const mine = sp.mine === "1" ? sp.mine : undefined;
  const payment = sp.payment === "paid" || sp.payment === "part" || sp.payment === "unpaid" ? sp.payment : undefined;
  const filters = { q: sp.q ?? "", status, customer: sp.customer ?? "", from: sp.from ?? "", to: sp.to ?? "", sort, due: due ?? "", mine: mine ?? "", payment: payment ?? "" };

  const [result, customer] = await Promise.all([
    listSalesAction({ q: filters.q, status, sort, contactId: filters.customer || undefined, from: filters.from || undefined, to: filters.to || undefined, due, mine, payment, page: Number(sp.page) || 1 }),
    filters.customer ? getContact(session.companyId, filters.customer) : null,
  ]);
  if (!result.ok) throw new Error(result.error.message);
  // A page past the end (old link, rows gone): show the last page instead.
  const { page, pageCount } = result.data;
  if (page > pageCount) {
    redirect(
      listHref("/sales", {
        ...filters,
        status: status === "all" ? "" : status,
        sort: sort === "newest" ? "" : sort,
        page: pageCount > 1 ? String(pageCount) : "",
      })
    );
  }

  return <SalesList list={result.data} filters={filters} customer={customer && { id: customer.id, name: customer.name }} canCorrect={session.role !== "STAFF"} />;
}
