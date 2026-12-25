"use client";

import { useState } from "react";
import { ListFilters } from "@/frontend/components/moppo/list-filters";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { searchSuppliers } from "@/frontend/features/purchases/lookups";
import { DateFilter } from "@/frontend/features/sales/SaleFilters";

export type SupplierReturnFilterValues = { q: string; waiting: string; supplier: string; from: string; to: string };

const TABS = [
  { value: "", label: "All" },
  { value: "1", label: "Waiting for supplier credit note" },
];

type Props = { filters: SupplierReturnFilterValues; supplier: { id: string; name: string } | null; count: string };

export function SupplierReturnFilters({ filters, supplier, count }: Props) {
  const [picked, setPicked] = useState(supplier);
  return (
    <ListFilters
      q={filters.q}
      searchLabel="Search number or supplier"
      tabs={{ param: "waiting", value: filters.waiting, label: "Show", options: TABS }}
      sort="newest"
      sorts={[]}
      defaultSort="newest"
      count={count}
      extra={{
        values: { supplier: filters.supplier, from: filters.from, to: filters.to },
        before: (values, set) => (
          <SearchCombobox
            value={values.supplier ? (supplier?.id === values.supplier ? supplier : picked) : null}
            onChange={(s) => {
              setPicked(s);
              set({ supplier: s?.id ?? "" });
            }}
            search={searchSuppliers}
            empty={() => "No suppliers match."}
            placeholder="All suppliers"
            aria-label="Supplier"
            showClear={Boolean(values.supplier)}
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
