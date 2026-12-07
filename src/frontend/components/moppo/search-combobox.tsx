"use client";

import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/frontend/components/ui/combobox";

type Option = { id: string; name: string };

type Props<T extends Option> = Omit<ComponentProps<typeof ComboboxInput>, "value" | "onChange"> & {
  value: T | null;
  onChange: (value: T | null) => void;
  /** Asks the server; define it outside the component so it stays the same function. */
  search: (q: string) => Promise<T[]>;
  /** The line shown when the search returns nothing. */
  empty: (q: string) => ReactNode;
  /** One option's row; the name by default. */
  option?: (o: T) => ReactNode;
};

/** A type-to-filter picker whose options come from the server, 300 ms after typing stops. */
export function SearchCombobox<T extends Option>({ value, onChange, search, empty, option, ...input }: Props<T>) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; options: T[] } | null>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const t = setTimeout(async () => {
      const options = await search(q).catch(() => []);
      if (!stale) setFound({ q, options });
    }, q ? 300 : 0);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [open, q, search]);

  return (
    <Combobox
      items={found?.options ?? []}
      filter={null}
      value={value}
      onValueChange={(v: T | null) => onChange(v)}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQ("");
      }}
      // Only typing searches; picking an option also changes the input's text.
      onInputValueChange={(v, details) => details.reason === "input-change" && setQ(v)}
      itemToStringLabel={(v: T) => v.name}
      isItemEqualToValue={(a: T, b: T) => a.id === b.id}
    >
      <ComboboxInput {...input} />
      <ComboboxContent className="min-w-64">
        <ComboboxEmpty>{found && found.q === q ? empty(q) : "Searching…"}</ComboboxEmpty>
        <ComboboxList>
          {(o: T) => (
            <ComboboxItem key={o.id} value={o}>
              {option ? option(o) : <span className="min-w-0 flex-1 truncate">{o.name}</span>}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
