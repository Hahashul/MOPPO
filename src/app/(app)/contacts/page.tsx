import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { DEFAULT_SORT, listHref, toSortKey } from "@/frontend/components/moppo/list-sort";
import { listContacts } from "@/backend/modules/contacts/service";
import { listFields } from "@/backend/modules/custom-fields/service";
import { ContactsList } from "@/frontend/features/contacts/ContactsList";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";

type SearchParams = Promise<{ q?: string; type?: string; status?: string; sort?: string; page?: string }>;

export const metadata = { title: "Contacts" };

export default async function ContactsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const q = sp.q ?? "";
  const type = sp.type === "customer" || sp.type === "supplier" ? sp.type : "";
  const status = sp.status === "archived" || sp.status === "all" ? sp.status : "active";
  const sort = toSortKey(sp.sort);

  const [result, fields] = await Promise.all([
    listContacts(session.companyId, { q, type, status, sort, page: Number(sp.page) || 1 }),
    listFields(session.companyId, "CONTACT"),
  ]);
  // A page past the end (old link, rows gone): show the last page instead.
  if (result.page > result.pageCount) {
    redirect(
      listHref("/contacts", {
        q,
        type,
        status: status === "active" ? "" : status,
        sort: sort === DEFAULT_SORT ? "" : sort,
        page: result.pageCount > 1 ? String(result.pageCount) : "",
      })
    );
  }

  return (
    <ContactsList
      contacts={result.contacts}
      total={result.total}
      page={result.page}
      pageCount={result.pageCount}
      fields={toFieldDefs(fields)}
      canManage={session.role !== "STAFF"}
      filters={{ q, type, status, sort }}
    />
  );
}
