import Link from "next/link";
import { FileMinus } from "lucide-react";
import type { NoteList, NoteRow } from "@/backend/modules/notes/schema";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { NoteFilters, type NoteFilterValues } from "./NoteFilters";
import { KIND_LABEL } from "./labels";
import { NoteStatus } from "./NoteStatus";

type Props = { list: NoteList; filters: NoteFilterValues; customer: { id: string; name: string } | null };

const columns: RecordColumn<NoteRow>[] = [
  { key: "number", header: "Number", primary: true, cell: (r) => r.number },
  { key: "kind", header: "Type", cell: (r) => <Badge>{KIND_LABEL[r.kind]}</Badge> },
  { key: "customer", header: "Customer", cell: (r) => <TextLink href={`/contacts/${r.contactId}`} className="max-w-36 truncate sm:max-w-xs">{r.contactName}</TextLink> },
  { key: "invoice", header: "Invoice", cell: (r) => <TextLink href={`/sales/${r.saleId}`}>{r.invoiceNumber}</TextLink> },
  { key: "date", header: "Date", hideOnMobile: true, cell: (r) => formatDay(r.date) },
  { key: "total", header: "Total", align: "right", cell: (r) => formatMoney(r.total) },
  { key: "left", header: "Credit left", align: "right", cell: (r) => (Number(r.creditLeft) > 0 ? formatMoney(r.creditLeft) : "—") },
  { key: "status", header: "Status", cell: (r) => <NoteStatus status={r.status} /> },
];

export function NotesList({ list, filters, customer }: Props) {
  const { rows, total, page, pageCount } = list;
  const params = { ...filters, kind: filters.kind === "all" ? "" : filters.kind };
  const filtered = Object.values(params).some(Boolean);

  return (
    <div className="space-y-6">
      <PageHeader title="Credit & debit notes" caption="Corrections to issued invoices." />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <NoteFilters filters={filters} customer={customer} count={`${total} ${total === 1 ? "note" : "notes"}`} />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/notes/${r.id}`}
            empty={
              filtered ? (
                <EmptyState
                  icon={FileMinus}
                  title="No notes match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/notes" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={FileMinus} title="No credit or debit notes yet" description="Open an invoice and choose Return or correct." />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/notes" params={params} page={page} pageCount={pageCount} />
    </div>
  );
}
