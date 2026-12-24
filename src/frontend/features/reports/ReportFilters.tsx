"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertCircleIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import { Input } from "@/frontend/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { searchCustomers } from "@/frontend/features/sales/lookups";
import { searchSuppliers } from "@/frontend/features/payments/lookups";
import { searchProducible } from "@/frontend/features/production/common";
import { searchReportItemsAction } from "@/backend/modules/reports/actions";
import { dateText } from "./format";
import type { Query } from "./params";

type Picked = { id: string; name: string };

export type FilterFields = {
  /** From and To, with the defaults the service uses when they are empty. */
  range?: { from: string; to: string };
  contact?: { kind: "customer" | "supplier"; selected: Picked | null };
  /** Registers: the "Show cancelled" box. */
  cancelled?: boolean;
  search?: boolean;
  /** Valuation: Status and "Include zero stock". */
  valuation?: boolean;
  /** Statement of a Customer & supplier contact. */
  side?: boolean;
  /** Movement: one item (its chart needs one). Production: the item made. */
  item?: { kind: "stock" | "producible"; selected: Picked | null };
};

export type Preset = { key: string; name: string; from: string; to: string };

type Props = {
  /** Today, This month, Last month, This year: dates worked out on the server. */
  presets: Preset[];
  values: Query;
  fields: FilterFields;
  /** e.g. "412 rows" */
  count: string;
  /** A service error that belongs to a field, shown under it. */
  error?: { field?: string; message: string } | null;
};

const FILTER_KEYS = ["from", "to", "contact", "cancelled", "q", "status", "zero", "side", "item", "kind"];
const STATUSES = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];
const SIDES = [
  { value: "RECEIVABLE", label: "Customer" },
  { value: "PAYABLE", label: "Supplier" },
];

async function searchAnyItem(q: string) {
  const res = await searchReportItemsAction({ q, limit: 20 });
  return res.ok ? res.data : [];
}

// A date input reports half-typed years (0002, 0020 …): only a full one goes to the URL.
function DateField({ label, value, onChange, invalid }: { label: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  return (
    <label className="grid gap-1.5 text-[13px] font-medium">
      {label}
      <Input
        type="date"
        className="h-9 w-full sm:w-36"
        value={text}
        aria-invalid={invalid || undefined}
        aria-describedby="rf-range-note"
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          if (!next || next >= "2000") onChange(next);
        }}
      />
    </label>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text), 300);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return (
    <label className="grid w-full gap-1.5 text-[13px] font-medium sm:w-72">
      Search
      <Input className="h-9" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or SKU" aria-label="Search name or SKU" />
    </label>
  );
}

function ChoiceSelect({ label, value, options, onChange, width }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; width: string }) {
  const names = Object.fromEntries(options.map((o) => [o.value, o.label]));
  return (
    <div className={`grid gap-1.5 text-[13px] font-medium ${width}`}>
      <span id={`rf-${label}`}>{label}</span>
      <Select value={value} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger aria-labelledby={`rf-${label}`} className="w-full data-[size=default]:h-9">
          <SelectValue>{(v: string) => names[v] ?? ""}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** The one filter bar of every report. Choices apply at once and live in the URL. */
export function ReportFilters({ presets, values, fields, count, error }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<Picked | null>(fields.contact?.selected ?? null);
  const [itemPicked, setItemPicked] = useState<Picked | null>(fields.item?.selected ?? null);

  // The dates show on the click, ahead of the rows.
  const [dates, setDates] = useOptimistic({ from: values.from ?? null, to: values.to ?? null });
  // False while only the search box is changing: typing keeps the rows on screen.
  const [reload, setReload] = useOptimistic(false);
  function go(patch: Record<string, string>) {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...values, ...patch })) if (v && k !== "page") next.set(k, v);
    const qs = next.toString();
    start(() => {
      setDates({ from: next.get("from"), to: next.get("to") });
      setReload(Object.keys(patch).join() !== "q");
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    });
  }
  const filtered = FILTER_KEYS.some((k) => values[k]);
  const clear = () => {
    setPicked(null);
    go(Object.fromEntries(FILTER_KEYS.map((k) => [k, ""])));
  };
  const range = fields.range;
  const from = dates.from ?? range?.from ?? "";
  const to = dates.to ?? range?.to ?? "";
  // Two presets can name the same days (April: This month and This year); the first one lights.
  const preset = presets.find((p) => p.from === from && p.to === to)?.key ?? null;
  const toError = error && (error.field === "to" || error.field === "from") ? error.message : undefined;
  const showCancelled = values.cancelled !== "0";

  return (
    <div className="mb-4 space-y-1.5">
      {range && (
        <Tabs
          value={preset}
          onValueChange={(key: string) => {
            const p = presets.find((x) => x.key === key);
            if (p) go({ from: p.from, to: p.to });
          }}
        >
          <TabsList aria-label="Period">
            {presets.map((p) => (
              <TabsTrigger key={p.key} value={p.key} className="px-3">{p.name}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <span data-pending={pending ? "" : undefined} data-reload={pending && reload ? "" : undefined} className="hidden" />
        {range && (
          <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
            <DateField label="From" value={from} onChange={(from) => go({ from })} />
            <DateField label="To" value={to} onChange={(to) => go({ to })} invalid={Boolean(toError)} />
          </div>
        )}
        {fields.contact && (
          <div className="grid w-full gap-1.5 text-[13px] font-medium sm:w-52">
            <span id="rf-contact">{fields.contact.kind === "customer" ? "Customer" : "Supplier"}</span>
            <SearchCombobox
              value={values.contact ? picked : null}
              onChange={(s) => {
                setPicked(s);
                go({ contact: s?.id ?? "" });
              }}
              search={fields.contact.kind === "customer" ? searchCustomers : searchSuppliers}
              empty={() => (fields.contact?.kind === "customer" ? "No customers match." : "No suppliers match.")}
              placeholder={fields.contact.kind === "customer" ? "All customers" : "All suppliers"}
              aria-labelledby="rf-contact"
              showClear={Boolean(values.contact)}
              className="h-9 w-full"
            />
          </div>
        )}
        {fields.item && (
          <div className="grid w-full gap-1.5 text-[13px] font-medium sm:w-52">
            <span id="rf-item">Item</span>
            <SearchCombobox
              value={values.item ? itemPicked : null}
              onChange={(s) => {
                setItemPicked(s);
                go({ item: s?.id ?? "" });
              }}
              search={fields.item.kind === "stock" ? searchAnyItem : searchProducible}
              empty={() => "No items match."}
              placeholder="Pick an item"
              aria-labelledby="rf-item"
              showClear={Boolean(values.item)}
              className="h-9 w-full"
            />
          </div>
        )}
        {fields.search && <SearchField value={values.q ?? ""} onChange={(q) => go({ q })} />}
        {fields.valuation && (
          <>
            <ChoiceSelect label="Status" value={values.status ?? "active"} options={STATUSES} onChange={(status) => go({ status: status === "active" ? "" : status })} width="w-full sm:w-40" />
            <label className="flex h-9 items-center gap-2 text-sm">
              <Checkbox checked={values.zero === "1"} onCheckedChange={(c) => go({ zero: c === true ? "1" : "" })} />
              Include zero stock
            </label>
          </>
        )}
        {fields.side && <ChoiceSelect label="Side" value={values.side ?? "RECEIVABLE"} options={SIDES} onChange={(side) => go({ side })} width="w-full sm:w-40" />}
        {fields.cancelled && (
          <label className="flex h-9 items-center gap-2 text-sm">
            <Checkbox checked={showCancelled} onCheckedChange={(c) => go({ cancelled: c === true ? "" : "0" })} />
            Show cancelled
          </label>
        )}
        <div className="ml-auto flex h-9 items-center gap-3 text-sm text-muted-foreground">
          {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          <span aria-live="polite">{count}</span>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={clear}>
              Clear filters
            </Button>
          )}
        </div>
      </div>
      {/* Under the bar, so a note or an error never moves a control. */}
      {range && toError && (
        <p id="rf-range-note" role="alert" className="flex items-start gap-1 text-xs text-destructive">
          <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" /> {toError}
        </p>
      )}
      {range && !toError && from === range.from && (
        <p id="rf-range-note" className="text-xs text-muted-foreground">
          From starts {dateText(range.from)}, the Indian financial year.
        </p>
      )}
    </div>
  );
}
