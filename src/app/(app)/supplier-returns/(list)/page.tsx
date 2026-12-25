import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { listSupplierReturnsAction } from "@/backend/modules/notes/actions";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { SupplierReturnsList } from "@/frontend/features/supplier-returns/SupplierReturnsList";
import { managerOnly } from "../../purchases/manager-only";

type SearchParams = Promise<{ q?: string; waiting?: string; supplier?: string; from?: string; to?: string; page?: string }>;

export const metadata = { title: "Supplier returns" };

export default async function SupplierReturnsPage({ searchParams }: { searchParams: SearchParams }) {
  await managerOnly();
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const filters = { q: sp.q ?? "", waiting: sp.waiting === "1" ? "1" : "", supplier: sp.supplier ?? "", from: sp.from ?? "", to: sp.to ?? "" };
  const [result, supplier] = await Promise.all([
    listSupplierReturnsAction({ q: filters.q, waiting: filters.waiting === "1", supplierId: filters.supplier || undefined, from: filters.from || undefined, to: filters.to || undefined, page: Number(sp.page) || 1 }),
    filters.supplier ? getContact(session.companyId, filters.supplier) : null,
  ]);
  if (!result.ok) throw new Error(result.error.message);
  const { page, pageCount } = result.data;
  if (page > pageCount) redirect(listHref("/supplier-returns", { ...filters, page: pageCount > 1 ? String(pageCount) : "" }));

  return <SupplierReturnsList list={result.data} filters={filters} supplier={supplier && { id: supplier.id, name: supplier.name }} />;
}
