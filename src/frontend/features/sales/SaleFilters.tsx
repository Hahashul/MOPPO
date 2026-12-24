"use client";

import { useState } from "react";
import { FilterChip, ListFilters } from "@/frontend/components/moppo/list-filters";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { searchCustomers } from "./lookups";

export type SaleFilterValues = { q: string; status: string; customer: string; from: string; to: string; sort: string; due: string; mine: string; payment: string };

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "DRAFT", label: "Draft" },
  { value: "ISSUED", label: "Issued" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "DISCARDED", label: "Discarded" },
];

const PAYMENTS: Record<string, string> = { all: "Any payment", paid: "Paid", part: "Part paid", unpaid: "Unpaid" };

const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "total_desc", label: "Highest total" },
];

// A date input reports half-typed years (0002, 0020 …): only a full one goes to the URL.
export function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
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
  filters: SaleFilterValues;
  /** The customer in the URL, for the picker's text. */
  customer: { id: string; name: string } | null;
  count: string;
};

export function SaleFilters({ filters, customer, count }: Props) {
  const [picked, setPicked] = useState(customer);
  return (
    <ListFilters
      q={filters.q}
      searchLabel="Search number or customer"
      tabs={{ param: "status", value: filters.status, label: "Status", options: STATUS_TABS }}
      sort={filters.sort}
      sorts={SORTS}
      defaultSort="newest"
      count={count}
      extra={{
        values: { customer: filters.customer, from: filters.from, to: filters.to, due: filters.due, mine: filters.mine, payment: filters.payment },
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
            <Select value={values.payment || "all"} onValueChange={(v) => set({ payment: v && v !== "all" ? v : "" })}>
              <SelectTrigger className="h-9 w-36" size="default" aria-label="Payment">
                <SelectValue>{(v: string) => PAYMENTS[v]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {Object.entries(PAYMENTS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {values.due ? (
              <FilterChip label="Overdue" onRemove={() => set({ due: "" })} />
            ) : (
              <Button variant="outline" onClick={() => set({ due: "overdue" })}>
                Overdue
              </Button>
            )}
            {values.mine && <FilterChip label="Only mine" onRemove={() => set({ mine: "" })} />}
          </div>
        ),
      }}
    />
  );
}
