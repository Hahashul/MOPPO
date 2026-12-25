import Link from "next/link";
import { Plus, Users } from "lucide-react";
import { deleteContactAction, setContactActiveAction } from "@/backend/modules/contacts/actions";
import { Button } from "@/frontend/components/ui/button";
import { RecordRowMenu } from "@/frontend/components/moppo/record-actions";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters, NoMatches } from "@/frontend/components/moppo/list-filters";
import { DEFAULT_SORT, listHref, type SortKey } from "@/frontend/components/moppo/list-sort";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { customCell } from "@/frontend/features/custom-fields/custom-cell";
import type { CustomFieldDef } from "@/frontend/features/custom-fields/defs";
import { CONTACT_TYPE_LABELS } from "./labels";

type Contact = {
  id: string;
  name: string;
  type: keyof typeof CONTACT_TYPE_LABELS;
  phone: string | null;
  creditLimit: { toString(): string };
  customFields: unknown;
  isActive: boolean;
};

type Props = {
  contacts: Contact[];
  total: number;
  page: number;
  pageCount: number;
  fields: CustomFieldDef[];
  canManage: boolean;
  filters: { q: string; type: string; status: string; sort: SortKey };
};

export function ContactsList({ contacts, total, page, pageCount, fields, canManage, filters }: Props) {
  const { q, type, status, sort } = filters;
  const params = { q, type, status: status === "active" ? "" : status, sort: sort === DEFAULT_SORT ? "" : sort };
  const filtered = Boolean(q || type || status !== "active");
  const addButton = (
    <Button nativeButton={false} render={<Link href="/contacts/new" />}>
      <Plus className="size-4" /> Add contact
    </Button>
  );

  const columns: RecordColumn<Contact>[] = [
    { key: "name", header: "Name", primary: true, cell: (c) => c.name },
    { key: "type", header: "Type", cell: (c) => CONTACT_TYPE_LABELS[c.type] },
    { key: "phone", header: "Phone", cell: (c) => c.phone },
    ...fields
      .filter((f) => f.showInList)
      .map((f) => ({
        key: `cf-${f.key}`,
        header: f.label,
        cell: (c: Contact) => customCell(f, c.customFields),
      })),
    {
      key: "creditLimit",
      header: "Credit limit",
      align: "right",
      cell: (c) => (c.type === "SUPPLIER" || Number(c.creditLimit.toString()) === 0 ? null : `₹${Number(c.creditLimit.toString()).toLocaleString("en-IN")}`),
    },
    ...(status === "all"
      ? [{ key: "status", header: "Status", cell: (c: Contact) => (c.isActive ? null : <span className="text-muted-foreground">Archived</span>) }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Contacts" action={
          <>
            {canManage && (
              <Button variant="outline" nativeButton={false} render={<Link href="/contacts/old-balances" />}>
                Old balances
              </Button>
            )}
            {(total > 0 || filtered) && addButton}
          </>
        }
      />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <ListFilters
          q={q}
          searchLabel="Search name, phone, email or code"
          filter={{
            param: "type",
            value: type,
            label: "Filter by contact type",
            allLabel: "All types",
            options: [
              { value: "customer", label: "Customer" },
              { value: "supplier", label: "Supplier" },
            ],
          }}
          status={status}
          sort={sort}
          count={`${total} ${total === 1 ? "contact" : "contacts"}`}
        />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={contacts}
            getKey={(c) => c.id}
            rowHref={(c) => `/contacts/${c.id}`}
            menu={(c) => (
              <RecordRowMenu
                id={c.id}
                name={c.name}
                noun="contact"
                isActive={c.isActive}
                action={setContactActiveAction}
                deleteAction={deleteContactAction}
                editHref={`/contacts/${c.id}/edit`}
                canManage={canManage}
              />
            )}
            empty={
              q ? (
                <NoMatches search={q} href={listHref("/contacts", { ...params, q: "" })} />
              ) : filtered ? (
                <EmptyState
                  icon={Users}
                  title="No contacts match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/contacts" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Users}
                  title="No contacts yet"
                  description="Add your first customer or supplier."
                  action={addButton}
                />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager
        basePath="/contacts"
        params={params}
        page={page}
        pageCount={pageCount}
      />
    </div>
  );
}
