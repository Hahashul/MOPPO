"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";
import { FormField } from "@/frontend/components/moppo/form-field";
import type { CustomFieldDef, CustomValues } from "./defs";

type Props = {
  fields: CustomFieldDef[];
  values: CustomValues;
  onChange: (key: string, value: string | boolean) => void;
};

export function CustomFieldInputs({ fields, values, onChange }: Props) {
  if (fields.length === 0) return null;

  return (
    <>
      {fields.map((f) => {
        const id = `cf-${f.key}`;
        const v = values[f.key];

        if (f.type === "BOOLEAN") {
          return (
            <Label key={f.key} className="flex cursor-pointer items-center gap-2 sm:col-span-2">
              <Checkbox checked={v === true} onCheckedChange={(c) => onChange(f.key, c === true)} />
              {f.label}
            </Label>
          );
        }

        const text = typeof v === "string" ? v : "";

        return (
          <FormField key={f.key} label={f.label} required={f.isRequired} id={id}>
            {f.type === "SELECT" ? (
              <Select value={text || null} onValueChange={(o) => onChange(f.key, o ?? "")} required={f.isRequired}>
                <SelectTrigger id={id} className="h-9 w-full" size="default">
                  <SelectValue placeholder="Choose an option" />
                </SelectTrigger>
                <SelectContent>
                  {!f.isRequired && <SelectItem value={null}>None</SelectItem>}
                  {f.options.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : f.type === "DATE" ? (
              <DateBox id={id} label={f.label} value={text} onChange={(v) => onChange(f.key, v)} required={f.isRequired} className="h-9" />
            ) : (
              <Input
                id={id}
                type={f.type === "NUMBER" ? "number" : "text"}
                step={f.type === "NUMBER" ? "any" : undefined}
                value={text}
                onChange={(e) => onChange(f.key, e.target.value)}
                required={f.isRequired}
                className="h-9"
              />
            )}
          </FormField>
        );
      })}
    </>
  );
}
