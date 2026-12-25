"use client";

import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { GST_SLABS, oldRateWarning } from "@/backend/lib/gst-rates";
import { indiaToday } from "@/frontend/features/stock/format";
import { listUrl } from "@/frontend/components/moppo/last-list";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createItemAction, updateItemAction } from "@/backend/modules/items/actions";
import type { ItemFormValues } from "@/backend/modules/items/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";
import { FormField } from "@/frontend/components/moppo/form-field";
import { FormLayout, FormSection } from "@/frontend/components/moppo/form-layout";
import { CustomFieldInputs } from "@/frontend/features/custom-fields/CustomFieldInputs";
import type { CustomFieldDef, CustomValues } from "@/frontend/features/custom-fields/defs";

// 12 and 28 mostly ended; an item that still needs one can have it typed in.
const OFFERED = GST_SLABS.filter((s) => s !== "12" && s !== "28");

// Blank required inputs get a message under the field before any save; the server still checks everything.
const REQUIRED = { name: "Enter a name", sku: "Enter a SKU", taxRate: "Enter a GST rate" } as const;

type Option = { id: string; name: string };

type Props = {
  mode: "create" | "edit";
  itemId?: string;
  initial: ItemFormValues;
  initialCustom: CustomValues;
  customFields: CustomFieldDef[];
  kinds: Option[];
  units: (Option & { wholeNumbers: boolean })[];
  /** Owner or admin: may open Settings. */
  canSetup: boolean;
  /** The item has a recipe, so production sets its cost. */
  made?: boolean;
};

function OptionSelect({
  id,
  value,
  options,
  placeholder,
  onChange,
}: {
  id: string;
  value: string;
  options: Option[];
  placeholder: string;
  onChange: (v: string) => void;
}) {
  const names = Object.fromEntries(options.map((o) => [o.id, o.name]));
  return (
    <Select value={value} onValueChange={(v) => onChange(v ?? "")} disabled={options.length === 0}>
      <SelectTrigger id={id} className="h-9 w-full" size="default">
        <SelectValue placeholder={placeholder}>{(v: string) => names[v] ?? placeholder}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ItemForm({ mode, itemId, initial, initialCustom, customFields, kinds, units, canSetup, made }: Props) {
  const router = useRouter();
  const [values, setValues] = useState<ItemFormValues>(initial);
  const [custom, setCustom] = useState<CustomValues>(initialCustom);
  const [errors, setErrors] = useState<string[]>([]);
  const [blank, setBlank] = useState<Partial<Record<keyof ItemFormValues, string>>>({});
  const [pending, startTransition] = useTransition();
  const { leave, leaveDialog } = useLeaveGuard(pending, JSON.stringify([values, custom]) !== JSON.stringify([initial, initialCustom]));
  const backHref = itemId ? `/items/${itemId}` : "/items";
  const unit = units.find((u) => u.id === values.unitId);
  const wholeUnit = unit?.wholeNumbers ? unit.name : null;

  function set<K extends keyof ItemFormValues>(key: K, value: ItemFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setBlank((b) => ({ ...b, [key]: undefined }));
  }

  // Props that tie a required input to its message under the field.
  function invalid(key: keyof typeof REQUIRED) {
    return blank[key] ? { "aria-invalid": true, "aria-describedby": `${key}-error` } : {};
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const missing = Object.fromEntries(
      Object.entries(REQUIRED).filter(([key]) => !values[key as keyof typeof REQUIRED].trim())
    );
    if (Object.keys(missing).length > 0) {
      setBlank(missing);
      document.getElementById(Object.keys(missing)[0])?.focus();
      return;
    }
    startTransition(async () => {
      try {
        const res =
          mode === "create"
            ? await createItemAction(values, custom)
            : await updateItemAction(itemId!, values, custom);
        if ("errors" in res) {
          setErrors(res.errors);
          // One id: a new error replaces the last, and a save clears it.
          if (res.errors.length > 0) toast.error(res.errors[0], { id: "item-form" });
          return;
        }
        setErrors([]);
        toast.success(mode === "create" ? "Item added." : "Item saved.", { id: "item-form" });
        router.push(`/items/${res.id}`);
      } catch {
        toast.error("Not saved. Try again.", { id: "item-form" });
      }
    });
  }

  const setupLink = canSetup ? (
    <Link href="/settings/item-setup" className="text-primary underline-offset-4 hover:underline">
      Set them up first.
    </Link>
  ) : (
    "Ask an owner or admin to set them up."
  );

  return (
    <form onSubmit={submit} noValidate>
      <FormLayout
        summary={[
          { label: "Name", value: values.name.trim() || null, wide: true },
          { label: "Type", value: kinds.find((k) => k.id === values.kindId)?.name ?? null, wide: true },
          { label: "SKU", value: values.sku.trim() || null, wide: true },
          { label: "Selling price", value: values.salePrice ? `₹${values.salePrice}` : null, wide: true },
        ]}
      >
        <FormSection title="Basic">
          <FormField label="Name" required id="name" error={blank.name}>
            <Input id="name" value={values.name} onChange={(e) => set("name", e.target.value)} required autoFocus className="h-9" {...invalid("name")} />
          </FormField>
          <FormField
            label="Type"
            required
            id="kindId"
            hint={kinds.length === 0 ? <>No item types yet. {setupLink}</> : undefined}
          >
            <OptionSelect id="kindId" value={values.kindId} options={kinds} placeholder="Choose a type" onChange={(v) => set("kindId", v)} />
          </FormField>
          <FormField label="SKU" required id="sku" hint="Letters, numbers and dashes; unique in your company." error={blank.sku}>
            <Input id="sku" value={values.sku} onChange={(e) => set("sku", e.target.value)} required className="h-9 font-mono" {...invalid("sku")} />
          </FormField>
          <FormField
            label="Unit"
            required
            id="unitId"
            hint={units.length === 0 ? <>No units yet. {setupLink}</> : undefined}
          >
            <OptionSelect id="unitId" value={values.unitId} options={units} placeholder="Choose a unit" onChange={(v) => set("unitId", v)} />
          </FormField>
          <FormField label="HSN" optional id="hsn">
            <Input id="hsn" value={values.hsn} onChange={(e) => set("hsn", e.target.value)} placeholder="e.g. 8539" maxLength={20} className="h-9 font-mono" />
          </FormField>
        </FormSection>

        <FormSection title="Pricing and tax">
          <FormField label="Selling price" id="salePrice" hint="Amount in ₹, up to 2 decimals.">
            <Input id="salePrice" value={values.salePrice} onChange={(e) => set("salePrice", e.target.value)} inputMode="decimal" className="h-9 tabular-nums" />
          </FormField>
          {values.costPrice !== null && (
            <FormField label="Cost price" id="costPrice" hint={made ? "Replaced by the cost of parts each time you finish production." : "Amount in ₹, up to 2 decimals."}>
              <Input id="costPrice" value={values.costPrice ?? ""} onChange={(e) => set("costPrice", e.target.value)} inputMode="decimal" className="h-9 tabular-nums" />
            </FormField>
          )}
          <FormField
            label="GST rate (%)"
            required
            id="taxRate"
            hint="One of the GST slabs; these are the usual ones."
            error={blank.taxRate}
            wide
          >
            <Input id="taxRate" value={values.taxRate} onChange={(e) => set("taxRate", e.target.value)} required inputMode="decimal" className="h-9 tabular-nums sm:w-40" {...invalid("taxRate")} />
            <div className="flex flex-wrap gap-2">
              {OFFERED.map((slab) => (
                <Button
                  key={slab}
                  type="button"
                  size="sm"
                  variant={values.taxRate === slab ? "secondary" : "outline"}
                  aria-pressed={values.taxRate === slab}
                  onClick={() => set("taxRate", slab)}
                >
                  {slab}%
                </Button>
              ))}
            </div>
            {/* An item has no document date: judge it as of today. */}
            <p role="status" className="text-sm text-muted-foreground empty:hidden">
              {oldRateWarning(values.taxRate, indiaToday())}
            </p>
          </FormField>
        </FormSection>

        <FormSection title="Stock">
          <FormField
            label="Reorder level"
            id="reorderLevel"
            hint={`Warn when stock on hand falls to this quantity.${wholeUnit ? ` Whole numbers only for ${wholeUnit}.` : ""}`}
          >
            <Input id="reorderLevel" value={values.reorderLevel} onChange={(e) => set("reorderLevel", e.target.value)} inputMode={wholeUnit ? "numeric" : "decimal"} className="h-9 tabular-nums" />
          </FormField>
        </FormSection>

        {customFields.length > 0 && (
          <FormSection title="Custom fields">
            <CustomFieldInputs
              fields={customFields}
              values={custom}
              onChange={(key, value) => setCustom((c) => ({ ...c, [key]: value }))}
            />
          </FormSection>
        )}
      </FormLayout>

      {errors.length > 0 && (
        <ul role="alert" className="mt-6 space-y-1 text-xs text-destructive">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <div className="mt-6 flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" disabled={pending} onClick={() => leave(listUrl(backHref))}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : mode === "create" ? "Add item" : "Save changes"}
        </Button>
      </div>
      {leaveDialog}
    </form>
  );
}
