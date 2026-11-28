import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listContacts } from "@/backend/modules/contacts/service";
import { listFields } from "@/backend/modules/custom-fields/service";
import { ContactsFilters } from "@/frontend/features/contacts/ContactsFilters";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";
import { DataTable, type DataTableColumn } from "@/frontend/components/ui/moppo/data-table";
import { EmptyState } from "@/frontend/components/ui/moppo/empty-state";
import { Button } from "@/frontend/components/ui/button";
import { Badge } from "@/frontend/components/ui/badge";

type SearchParams = Promise<{
  q?: string;
  type?: string;
  status?: string;
  page?: string;
}>;

function formatValue(v: unknown) {
  if (v === undefined || v === null || v === "") return "–";
  if (v === true) return "Yes";
  if (v === false) return "No";
  return String(v);
}

function typeBadge(type: string) {
  switch (type) {
    case "CUSTOMER":
      return <Badge variant="default">Customer</Badge>;
    case "SUPPLIER":
      return <Badge variant="secondary">Supplier</Badge>;
    case "BOTH":
      return <Badge variant="outline">Customer & supplier</Badge>;
    default:
      return <Badge variant="secondary">{type}</Badge>;
  }
}

type ContactRow = {
  id: string;
  name: string;
  type: string;
  phone: string | null;
  code: string | null;
  creditLimit: string;
} & Record<string, unknown>;

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const q = sp.q ?? "";
  const type = sp.type === "customer" || sp.type === "supplier" ? sp.type : "";
  const status = sp.status === "archived" ? "archived" : "active";

  const [result, fields] = await Promise.all([
    listContacts(session.companyId, {
      q,
      type,
      status,
      page: Number(sp.page) || 1,
    }),
    listFields(session.companyId, "CONTACT"),
  ]);

  const shownFields = fields.filter((f) => f.showInList);

  const columns: DataTableColumn[] = [
    { key: "name", header: "Name" },
    { key: "type", header: "Type" },
    { key: "phone", header: "Phone" },
    ...shownFields.map((c) => ({ key: c.key, header: c.label })),
    { key: "creditLimit", header: "Credit limit", align: "right" },
  ];

  const rows: ContactRow[] = result.contacts.map((c) => {
    const custom = (c.customFields ?? {}) as Record<string, unknown>;
    return {
      id: c.id,
      name: c.name,
      type: c.type,
      phone: c.phone,
      code: c.code,
      creditLimit:
        c.type === "SUPPLIER" ? "–" : `₹${Number(c.creditLimit).toLocaleString("en-IN")}`,
      ...Object.fromEntries(shownFields.map((f) => [f.key, formatValue(custom[f.key])])),
      href: `/contacts/${c.id}`,
    };
  });

  function pageHref(page: number) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (type) params.set("type", type);
    if (status !== "active") params.set("status", status);
    params.set("page", String(page));
    return `/contacts?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts"
        caption={`${result.total} ${status === "archived" ? "archived" : "active"} ${
          result.total === 1 ? "contact" : "contacts"
        }`}
        action={
          <Button nativeButton={false} render={<Link href="/contacts/new" />} className="w-full sm:w-auto">
            + Add contact
          </Button>
        }
      />

      <ContactsFilters q={q} type={type} status={status} />

      {result.contacts.length === 0 ? (
        <EmptyState
          title={
            q || type || status === "archived"
              ? "No contacts match your search."
              : "No contacts yet. Add your first customer or supplier."
          }
          action={
            <Button nativeButton={false} render={<Link href="/contacts/new" />} className="w-full sm:w-auto">
              + Add contact
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          rowKey="id"
          cellRenderers={{
            type: (row) => typeBadge(row.type),
          }}
        />
      )}

      {result.pageCount > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Page {result.page} of {result.pageCount}
          </span>
          <div className="flex gap-2">
            {result.page > 1 && (
              <Button variant="ghost" nativeButton={false} render={<Link href={pageHref(result.page - 1)} />}>
                Previous
              </Button>
            )}
            {result.page < result.pageCount && (
              <Button variant="ghost" nativeButton={false} render={<Link href={pageHref(result.page + 1)} />}>
                Next
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}