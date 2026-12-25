"use client";

import Link from "next/link";
import { FileText, Plus } from "lucide-react";
import type { QuotationList, QuotationListRow } from "@/backend/modules/quotations/schema";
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
import { QuotationStatusBadge } from "./QuotationStatusBadge";

const TABS = [
  { value: "all", label: "All" },
  { value: "DRAFT", label: "Draft" },
  { value: "SENT", label: "Sent" },
  { value: "ACCEPTED", label: "Accepted" },
  { value: "LOST", label: "Lost" },
  { value: "expired", label: "Expired" },
];

const columns: RecordColumn<QuotationListRow>[] = [
  { key: "number", header: "Number", primary: true, cell: (r) => r.number },
  {
    key: "buyer",
    header: "Customer",
    cell: (r) => (
      <TextLink href={`/contacts/${r.contactId}`} className="max-w-36 truncate sm:max-w-xs">
        {r.buyerName}
      </TextLink>
    ),
  },
  { key: "quoteDate", header: "Date", hideOnMobile: true, cell: (r) => formatDay(r.quoteDate) },
  { key: "validUntil", header: "Valid until", hideOnMobile: true, cell: (r) => (r.validUntil ? formatDay(r.validUntil) : "—") },
  { key: "total", header: "Total", align: "right", cell: (r) => formatMoney(r.total) },
  { key: "status", header: "Status", cell: (r) => <QuotationStatusBadge status={r.status} expired={r.expired} /> },
];

const addQuotation = (
  <Button nativeButton={false} render={<Link href="/quotations/new" />}>
    <Plus className="size-4" /> New quotation
  </Button>
);

export function QuotationsList({ list, q, status }: { list: QuotationList; q: string; status: string }) {
  const { rows, total, page, pageSize } = list;
  const params = { q, status: status === "all" ? "" : status };
  const filtered = Boolean(params.q || params.status);

  return (
    <div className="space-y-6">
      <PageHeader title="Quotations" caption="Prices offered to customers. They change no stock or money." action={total > 0 || filtered ? addQuotation : undefined} />
      <div className="group/data has-data-pending:[&_tbody]:opacity-50">
        <ListFilters
          q={q}
          searchLabel="Search number or customer"
          tabs={{ param: "status", value: status, label: "Status", options: TABS }}
          sort="newest"
          sorts={[]}
          defaultSort="newest"
          count={`${total} ${total === 1 ? "quotation" : "quotations"}`}
        />
        <ReloadArea skeleton={<RecordTableSkeleton columns={columns.length} />}>
          <RecordTable
            columns={columns}
            rows={rows}
            getKey={(r) => r.id}
            rowHref={(r) => `/quotations/${r.id}`}
            empty={
              filtered ? (
                <EmptyState
                  icon={FileText}
                  title="No quotations match these filters."
                  action={
                    <Button variant="outline" nativeButton={false} render={<Link href="/quotations" />}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState icon={FileText} title="No quotations yet" description="Offer a customer a price. Turn it into an invoice when they agree." action={addQuotation} />
              )
            }
          />
        </ReloadArea>
      </div>
      <ListPager basePath="/quotations" params={params} page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} />
    </div>
  );
}
