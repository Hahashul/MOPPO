import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { listNotesAction } from "@/backend/modules/notes/actions";
import { listHref } from "@/frontend/components/moppo/list-sort";
import { NotesList } from "@/frontend/features/notes/NotesList";

type SearchParams = Promise<{ q?: string; kind?: string; customer?: string; from?: string; to?: string; page?: string }>;

export const metadata = { title: "Credit & debit notes" };

export default async function NotesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const kind = sp.kind === "SALE_CREDIT" || sp.kind === "SALE_DEBIT" ? sp.kind : "all";
  const filters = { q: sp.q ?? "", kind, customer: sp.customer ?? "", from: sp.from ?? "", to: sp.to ?? "" };
  const [result, customer] = await Promise.all([
    listNotesAction({ q: filters.q, kind, contactId: filters.customer || undefined, from: filters.from || undefined, to: filters.to || undefined, page: Number(sp.page) || 1 }),
    filters.customer ? getContact(session.companyId, filters.customer) : null,
  ]);
  if (!result.ok) throw new Error(result.error.message);
  const { page, pageCount } = result.data;
  if (page > pageCount) {
    redirect(listHref("/notes", { ...filters, kind: kind === "all" ? "" : kind, page: pageCount > 1 ? String(pageCount) : "" }));
  }

  return <NotesList list={result.data} filters={filters} customer={customer && { id: customer.id, name: customer.name }} />;
}
