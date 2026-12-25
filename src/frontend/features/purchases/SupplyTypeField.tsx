"use client";

import { FormField } from "@/frontend/components/moppo/form-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";

type SupplyType = "INTRA" | "INTER";
const LABELS: Record<string, string> = { INTRA: "Same state (CGST + SGST)", INTER: "Other state (IGST)" };

type Props = { value: SupplyType; onChange: (value: SupplyType) => void; disabled: boolean; hint?: string; error?: string };

/** The supply type box of the bill and purchase order forms. */
export function SupplyTypeField({ value, onChange, disabled, hint, error }: Props) {
  return (
    <FormField label="Supply type" id="supplyType" hint={hint} error={error}>
      <Select value={value} onValueChange={(v) => v && onChange(v as SupplyType)} disabled={disabled}>
        <SelectTrigger id="supplyType" className="w-full data-[size=default]:h-11 sm:data-[size=default]:h-9" size="default">
          <SelectValue>{(v: string) => LABELS[v]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {Object.entries(LABELS).map(([v, label]) => (
            <SelectItem key={v} value={v}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}
