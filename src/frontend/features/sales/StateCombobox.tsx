"use client";

import { GST_STATES } from "@/backend/lib/gstin";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/frontend/components/ui/combobox";

// A-Z for the person choosing; GST_STATES itself is keyed by code.
const STATES = Object.entries(GST_STATES)
  .map(([code, name]) => ({ id: code, name }))
  .sort((a, b) => a.name.localeCompare(b.name));
type State = (typeof STATES)[number];

type Props = {
  /** The 2-digit GST state code; "" for none. */
  value: string;
  onChange: (code: string) => void;
  disabled: boolean;
  invalid: boolean;
};

/** The buyer's state picker of the invoice and quotation forms. */
export function StateCombobox({ value, onChange, disabled, invalid }: Props) {
  const picked = STATES.find((s) => s.id === value) ?? null;
  return (
    <Combobox
      items={STATES}
      value={picked}
      onValueChange={(s: State | null) => onChange(s?.id ?? "")}
      itemToStringLabel={(s: State) => s.name}
      isItemEqualToValue={(a: State, b: State) => a.id === b.id}
      disabled={disabled}
    >
      <ComboboxInput id="buyerStateCode" disabled={disabled} placeholder={picked?.name ?? "Choose a state"} aria-invalid={invalid || undefined} className="h-11 w-full sm:h-9" />
      <ComboboxContent>
        <ComboboxEmpty>No state matches.</ComboboxEmpty>
        <ComboboxList>
          {(s: State) => (
            <ComboboxItem key={s.id} value={s}>
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{s.id}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
