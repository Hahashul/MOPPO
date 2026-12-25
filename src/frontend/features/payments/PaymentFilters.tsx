"use client";

import { FilterChip, ListFilters } from "@/frontend/components/moppo/list-filters";
import { DateFilter } from "@/frontend/features/sales/SaleFilters";

export type PaymentFilterValues = { direction: "RECEIVED" | "PAID"; q: string; contact: string; from: string; to: string; sort: string; noAccount: string };

const TABS = [
  { value: "RECEIVED", label: "Received" },
  { value: "PAID", label: "Paid" },
];

const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "amount_desc", label: "Highest amount" },
];

type Props = { filters: PaymentFilterValues; contact: { id: string; name: string } | null; count: string; manager: boolean };

export function PaymentFilters({ filters, contact, count, manager }: Props) {
  return (
    <ListFilters
      q={filters.q}
      searchLabel={`Search number, ${filters.direction === "PAID" ? "supplier" : "customer"} or reference`}
      // Staff only have customer payments, so there is nothing to switch.
      // Both directions at once, so no tab is the chosen one.
      tabs={manager && !filters.noAccount ? { param: "direction", value: filters.direction, label: "Direction", options: TABS } : undefined}
      sort={filters.sort}
      sorts={SORTS}
      defaultSort="newest"
      count={count}
      extra={{
        values: { noAccount: filters.noAccount, contact: filters.contact, from: filters.from, to: filters.to },
        after: (values, set) => (
          <div className="flex flex-wrap items-center gap-3">
            <DateFilter label="From" value={values.from} onChange={(from) => set({ from })} />
            <DateFilter label="To" value={values.to} onChange={(to) => set({ to })} />
            {values.noAccount && <FilterChip label="No account" onRemove={() => set({ noAccount: "" })} />}
            {values.contact && <FilterChip label={contact?.name ?? "One contact"} onRemove={() => set({ contact: "" })} />}
          </div>
        ),
      }}
    />
  );
}
