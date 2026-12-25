import Link from "next/link";
import { Undo2Icon } from "lucide-react";
import type { SupplierReturnList } from "@/backend/modules/notes/schema";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { NoteStatus } from "@/frontend/features/notes/NoteStatus";
import { formatDay } from "@/frontend/features/stock/format";
import { CreditNoteState } from "./status";
import { SupplierReturnFilters, type SupplierReturnFilterValues } from "./SupplierReturnFilters";

type Props = { list: SupplierReturnList; filters: SupplierReturnFilterValues; supplier: { id: string; name: string } | null };

const columns: RecordColumn<SupplierReturnList["rows"][number]>[] = [
  { key: "number", header: "Number", primary: true, cell: (r) => r.number },
  { key: "supplier", header: "Supplier", cell: (r) => <TextLink href={`/contacts/${r.supplierId}`} className="max-w-36 truncate sm:max-w-xs">{r.supplierName}</TextLink> },
  { key: "bill", header: "Bill", cell: (r) => <TextLink href={`/purchases/${r.purchaseId}`}>{r.purchaseNumber}</TextLink> },
  { key: "date", header: "Date", hideOnMobile: true, cell: (r) => formatDay(r.date) },
  { key: "total", header: "Total", align: "right", cell: (r) => formatMoney(r.total) },
  { key: "note", header: "Supplier credit note", cell: (r) => <CreditNoteState waiting={r.waiting} number={r.supplierNoteNo} /> },
  { key: "status", header: "Status", cell: (r) => <NoteStatus status={r.status} /> },
];

export function SupplierReturnsList({ list, filters, supplier }: Props) {
  const { rows, total, page, pageCount } = list;
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-6">
      <PageHeader title="Supplier returns" caption="Goods sent back to suppliers, or never received." />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <SupplierReturnFilters filters={filters} supplier={supplier} count={`${total} ${total === 1 ? "return" : "returns"}`} />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/supplier-returns/${r.id}`}
            empty={
              filtered ? (
                <EmptyState
                  icon={Undo2Icon}
                  title="No supplier returns match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/supplier-returns" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={Undo2Icon} title="No supplier returns yet" description="Open a received bill and choose Return to supplier." />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/supplier-returns" params={filters} page={page} pageCount={pageCount} />
    </div>
  );
}
