"use client";

import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { DateFilter } from "@/frontend/features/sales/SaleFilters";

export type PaymentFilterValues = { direction: "RECEIVED" | "PAID"; q: string; from: string; to: string; sort: string };

const TABS = [
  { value: "RECEIVED", label: "Received" },
  { value: "PAID", label: "Paid" },
];

const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "amount_desc", label: "Highest amount" },
];

export function PaymentFilters({ filters, count, manager }: { filters: PaymentFilterValues; count: string; manager: boolean }) {
  return (
    <ListFilters
      q={filters.q}
      searchLabel="Search number, contact or reference"
      // Staff only have customer payments, so there is nothing to switch.
      tabs={manager ? { param: "direction", value: filters.direction, label: "Direction", options: TABS } : undefined}
      sort={filters.sort}
      sorts={SORTS}
      defaultSort="newest"
      count={count}
      extra={{
        values: { from: filters.from, to: filters.to },
        after: (values, set) => (
          <div className="flex flex-wrap items-center gap-3">
            <DateFilter label="From" value={values.from} onChange={(from) => set({ from })} />
            <DateFilter label="To" value={values.to} onChange={(to) => set({ to })} />
          </div>
        ),
      }}
    />
  );
}
