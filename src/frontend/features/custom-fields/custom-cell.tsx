import { Check } from "lucide-react";
import { formatCustomValue, type CustomFieldDef } from "./defs";

/** A custom value in a list cell: a check mark for Yes, nothing for No or empty. */
export function customCell(f: CustomFieldDef, customFields: unknown) {
  const raw = (customFields as Record<string, unknown> | null)?.[f.key];
  if (f.type === "BOOLEAN") return raw === true ? <Check className="size-4" aria-label="Yes" /> : null;
  return formatCustomValue(f, raw);
}
