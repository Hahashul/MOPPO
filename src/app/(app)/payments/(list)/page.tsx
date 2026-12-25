import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { listPaymentsAction } from "@/backend/modules/payments/actions";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { PaymentsList } from "@/frontend/features/payments/PaymentsList";

type SearchParams = Promise<{ direction?: string; q?: string; contact?: string; from?: string; to?: string; sort?: string; page?: string; noAccount?: string }>;

export const metadata = { title: "Payments" };

export default async function PaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const manager = session.role !== "STAFF";
  const direction = manager && sp.direction === "PAID" ? "PAID" : "RECEIVED";
  const sort = sp.sort === "oldest" || sp.sort === "amount_desc" ? sp.sort : "newest";
  const filters = { direction, q: sp.q ?? "", contact: sp.contact ?? "", from: sp.from ?? "", to: sp.to ?? "", sort, noAccount: manager && sp.noAccount === "1" ? "1" : "" } as const;

  const [result, contact] = await Promise.all([
    listPaymentsAction({ direction: filters.noAccount ? "all" : direction, noAccount: filters.noAccount || undefined, q: filters.q, sort, contactId: filters.contact || undefined, from: filters.from || undefined, to: filters.to || undefined, page: Number(sp.page) || 1 }),
    filters.contact ? getContact(session.companyId, filters.contact) : null,
  ]);
  if (!result.ok) throw new Error(result.error.message);
  // A page past the end (old link, rows gone): show the last page instead.
  const { page, pageCount } = result.data;
  if (page > pageCount) {
    redirect(
      listHref("/payments", {
        ...filters,
        direction: direction === "RECEIVED" ? "" : direction,
        sort: sort === "newest" ? "" : sort,
        page: pageCount > 1 ? String(pageCount) : "",
      })
    );
  }

  return <PaymentsList list={result.data} filters={filters} contact={contact && { id: contact.id, name: contact.name }} manager={manager} />;
}
