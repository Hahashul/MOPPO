"use client";

import Link from "next/link";
import { Plus, Truck } from "lucide-react";
import type { ChallanList, ChallanListRow } from "@/backend/modules/challans/schema";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, RecordTableSkeleton, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { ChallanStatusBadge } from "./ChallanStatusBadge";
import { PURPOSE_LABEL } from "./labels";

const TABS = [
  { value: "all", label: "All" },
  { value: "OPEN", label: "Open" },
  { value: "RETURNED", label: "Returned" },
  { value: "INVOICED", label: "Invoiced" },
  { value: "CANCELLED", label: "Cancelled" },
];

const columns: RecordColumn<ChallanListRow>[] = [
  { key: "number", header: "Number", primary: true, cell: (r) => r.number },
  {
    key: "to",
    header: "To",
    cell: (r) => (
      <TextLink href={`/contacts/${r.contactId}`} className="max-w-36 truncate sm:max-w-xs">
        {r.buyerName}
      </TextLink>
    ),
  },
  { key: "purpose", header: "Purpose", hideOnMobile: true, cell: (r) => PURPOSE_LABEL[r.purpose] },
  { key: "date", header: "Date", hideOnMobile: true, cell: (r) => formatDay(r.challanDate) },
  { key: "total", header: "Value", align: "right", cell: (r) => formatMoney(r.total) },
  { key: "status", header: "Status", cell: (r) => <ChallanStatusBadge status={r.status} /> },
];

const addChallan = (
  <Button nativeButton={false} render={<Link href="/challans/new" />}>
    <Plus className="size-4" /> New challan
  </Button>
);

export function ChallansList({ list, q, status }: { list: ChallanList; q: string; status: string }) {
  const { rows, total, page, pageSize } = list;
  const params = { q, status: status === "all" ? "" : status };
  const filtered = Boolean(params.q || params.status);

  return (
    <div className="space-y-6">
      <PageHeader title="Delivery challans" caption="Goods that leave without an invoice. They change no stock or money." action={total > 0 || filtered ? addChallan : undefined} />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <ListFilters
          q={q}
          searchLabel="Search number or name"
          tabs={{ param: "status", value: status, label: "Status", options: TABS }}
          sort="newest"
          sorts={[]}
          defaultSort="newest"
          count={`${total} ${total === 1 ? "challan" : "challans"}`}
        />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/challans/${r.id}`}
            empty={
              filtered ? (
                <EmptyState
                  icon={Truck}
                  title="No challans match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/challans" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={Truck} title="No challans yet" description="Make one when goods leave for job work, a sample, or to be invoiced later." action={addChallan} />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/challans" params={params} page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} />
    </div>
  );
}
