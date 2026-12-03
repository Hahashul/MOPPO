import Link from "next/link";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { DataTable, type DataTableColumn } from "@/frontend/components/moppo/data-table";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { formatCustomValue, type CustomFieldDef } from "@/frontend/features/custom-fields/defs";

type Contact = {
  id: string;
  name: string;
  type: string;
  phone: string | null;
  code: string | null;
  creditLimit: { toString(): string };
  customFields: unknown;
};

type Props = {
  contacts: Contact[];
  total: number;
  page: number;
  pageCount: number;
  fields: CustomFieldDef[];
  filters: { q: string; type: string; status: string };
};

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

export function ContactsList({ contacts, total, page, pageCount, fields, filters }: Props) {
  const { q, type, status } = filters;
  const shownFields = fields.filter((f) => f.showInList);

  const columns: DataTableColumn[] = [
    { key: "name", header: "Name", linkRow: true },
    { key: "type", header: "Type" },
    { key: "phone", header: "Phone" },
    ...shownFields.map((c) => ({ key: c.key, header: c.label })),
    { key: "creditLimit", header: "Credit limit", align: "right" },
  ];

  const rows = contacts.map((c) => {
    const custom = (c.customFields ?? {}) as Record<string, unknown>;
    return {
      id: c.id,
      name: c.name,
      type: typeBadge(c.type),
      phone: c.phone,
      code: c.code,
      creditLimit:
        c.type === "SUPPLIER" ? "–" : `₹${Number(c.creditLimit).toLocaleString("en-IN")}`,
      ...Object.fromEntries(shownFields.map((f) => [f.key, formatCustomValue(f, custom[f.key])])),
      href: `/contacts/${c.id}`,
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts"
        caption={`${total} ${status === "archived" ? "archived" : "active"} ${
          total === 1 ? "contact" : "contacts"
        }`}
        action={
          <Button nativeButton={false} render={<Link href="/contacts/new" />} className="w-full sm:w-auto">
            + Add contact
          </Button>
        }
      />

      <ListFilters
        q={q}
        searchLabel="Search name, phone, email or code"
        filter={{
          param: "type",
          value: type,
          label: "Filter by contact type",
          allLabel: "All contacts",
          options: [
            { value: "customer", label: "Customers" },
            { value: "supplier", label: "Suppliers" },
          ],
        }}
        status={status}
      />

      {contacts.length === 0 ? (
        <EmptyState
          title={
            q || type || status === "archived"
              ? "No contacts match your search."
              : "No contacts yet. Add your first customer or supplier."
          }
        />
      ) : (
        <DataTable columns={columns} data={rows} rowKey="id" />
      )}

      <ListPager
        basePath="/contacts"
        params={{ q, type, status: status === "active" ? "" : status }}
        page={page}
        pageCount={pageCount}
      />
    </div>
  );
}
