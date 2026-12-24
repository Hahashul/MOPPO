"use client";

import { useState } from "react";
import { FilterChip, ListFilters } from "@/frontend/components/moppo/list-filters";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { Input } from "@/frontend/components/ui/input";
import { searchSuppliers } from "./lookups";

export type PurchaseFilterValues = { q: string; status: string; supplier: string; from: string; to: string; sort: string; due: string };

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "DRAFT", label: "Draft" },
  { value: "RECEIVED", label: "Received" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "DISCARDED", label: "Discarded" },
];

const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "total_desc", label: "Highest total" },
];

// A date input reports half-typed years (0002, 0020 …): only a full one goes to the URL.
function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      {label}
      <Input
        type="date"
        className="h-9 w-36 text-foreground"
        value={text}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          if (!next || next >= "2000") onChange(next);
        }}
      />
    </label>
  );
}

type Props = {
  filters: PurchaseFilterValues;
  /** The supplier in the URL, for the picker's text. */
  supplier: { id: string; name: string } | null;
  count: string;
};

export function PurchaseFilters({ filters, supplier, count }: Props) {
  const [picked, setPicked] = useState(supplier);
  return (
    <ListFilters
      q={filters.q}
      searchLabel="Search number, bill no. or supplier"
      tabs={{ param: "status", value: filters.status, label: "Status", options: STATUS_TABS }}
      sort={filters.sort}
      sorts={SORTS}
      defaultSort="newest"
      count={count}
      extra={{
        values: { supplier: filters.supplier, from: filters.from, to: filters.to, due: filters.due },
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
          // One group, so the two dates wrap together.
          <div className="flex flex-wrap items-center gap-3">
            <DateFilter label="From" value={values.from} onChange={(from) => set({ from })} />
            <DateFilter label="To" value={values.to} onChange={(to) => set({ to })} />
            {values.due && <FilterChip label={values.due === "week" ? "Due in 7 days" : "Overdue"} onRemove={() => set({ due: "" })} />}
          </div>
        ),
      }}
    />
  );
}
