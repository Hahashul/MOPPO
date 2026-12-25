"use client";

import { useState } from "react";
import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { searchCustomers } from "@/frontend/features/sales/lookups";
import { DateFilter } from "@/frontend/features/sales/SaleFilters";

export type NoteFilterValues = { q: string; kind: string; customer: string; from: string; to: string };

const KIND_TABS = [
  { value: "all", label: "All" },
  { value: "SALE_CREDIT", label: "Credit notes" },
  { value: "SALE_DEBIT", label: "Debit notes" },
];

type Props = { filters: NoteFilterValues; customer: { id: string; name: string } | null; count: string };

export function NoteFilters({ filters, customer, count }: Props) {
  const [picked, setPicked] = useState(customer);
  return (
    <ListFilters
      q={filters.q}
      searchLabel="Search number or customer"
      tabs={{ param: "kind", value: filters.kind, label: "Type", options: KIND_TABS }}
      sort="newest"
      sorts={[]}
      defaultSort="newest"
      count={count}
      extra={{
        values: { customer: filters.customer, from: filters.from, to: filters.to },
        before: (values, set) => (
          <SearchCombobox
            value={values.customer ? (customer?.id === values.customer ? customer : picked) : null}
            onChange={(s) => {
              setPicked(s);
              set({ customer: s?.id ?? "" });
            }}
            search={searchCustomers}
            empty={() => "No customers match."}
            placeholder="All customers"
            aria-label="Customer"
            showClear={Boolean(values.customer)}
            className="h-9 w-52"
          />
        ),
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
