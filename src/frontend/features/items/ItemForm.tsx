"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createItemAction,
  updateItemAction,
} from "@/backend/modules/items/actions";
import type { ItemFormValues } from "@/backend/modules/items/schema";
import { Button } from "@/frontend/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";
import { CustomFieldInputs } from "@/frontend/features/custom-fields/CustomFieldInputs";
import type { CustomFieldDef, CustomValues } from "@/frontend/features/custom-fields/defs";
import { FormField } from "@/frontend/components/moppo/form-field";

const GST_SLABS = [0, 5, 12, 18, 28];

function Help({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

type Props = {
  mode: "create" | "edit";
  itemId?: string;
  initial: ItemFormValues;
  initialCustom: CustomValues;
  customFields: CustomFieldDef[];
  kinds: { id: string; name: string }[];
  units: { id: string; name: string }[];
  archiveAction?: React.ReactNode;
};

export function ItemForm({
  mode,
  itemId,
  initial,
  initialCustom,
  customFields,
  kinds,
  units,
  archiveAction,
}: Props) {
  const router = useRouter();
  const [values, setValues] = useState<ItemFormValues>(initial);
  const [custom, setCustom] = useState<CustomValues>(initialCustom);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  function set<K extends keyof ItemFormValues>(
    key: K,
    value: ItemFormValues[K]
  ) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res =
        mode === "create"
          ? await createItemAction(values, custom)
          : await updateItemAction(itemId!, values, custom);
      if ("errors" in res) {
        setErrors(res.errors);
        if (res.errors.length > 0) toast.error(res.errors[0]);
        return;
      }
      toast.success(mode === "create" ? "Item added." : "Item saved.");
      router.push("/items");
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card className="shadow-elevation-1">
        <CardHeader>
          <CardTitle className="text-xl">Basic</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Name" required id="name">
              <Input
                id="name"
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
                required
                autoFocus
                className="h-9"
              />
            </FormField>

            <FormField label="Type" required id="kindId">
              <Select
                value={values.kindId}
                onValueChange={(v) => set("kindId", v ?? "")}
                disabled={kinds.length === 0}
              >
                <SelectTrigger id="kindId" className="h-9 w-full" size="default">
                  <SelectValue placeholder="Choose a type" />
                </SelectTrigger>
                <SelectContent>
                  {kinds.map((k) => (
                    <SelectItem key={k.id} value={k.id}>
                      {k.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {kinds.length === 0 && (
                <Help>
                  No item types yet.{" "}
                  <Link href="/settings/item-setup" className="underline">
                    Set up item types first.
                  </Link>
                </Help>
              )}
            </FormField>

            <FormField label="SKU" required id="sku">
              <Input
                id="sku"
                value={values.sku}
                onChange={(e) => set("sku", e.target.value)}
                placeholder="e.g. LED-BULB-12W"
                required
                className="h-9 font-mono"
              />
              <Help>Letters, numbers and dashes - unique per company.</Help>
            </FormField>

            <FormField label="Unit" required id="unitId">
              <Select
                value={values.unitId}
                onValueChange={(v) => set("unitId", v ?? "")}
                disabled={units.length === 0}
              >
                <SelectTrigger id="unitId" className="h-9 w-full" size="default">
                  <SelectValue placeholder="Choose a unit" />
                </SelectTrigger>
                <SelectContent>
                  {units.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {units.length === 0 && (
                <Help>
                  No units yet.{" "}
                  <Link href="/settings/item-setup" className="underline">
                    Set up units first.
                  </Link>
                </Help>
              )}
            </FormField>

            <FormField label="HSN" id="hsn">
              <Input
                id="hsn"
                value={values.hsn}
                onChange={(e) => set("hsn", e.target.value)}
                placeholder="e.g. 8539"
                inputMode="numeric"
                className="h-9 font-mono"
              />
              <Help>4 to 8 digits.</Help>
            </FormField>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-elevation-1">
        <CardHeader>
          <CardTitle className="text-xl">Pricing and tax</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="GST rate (%)" id="taxRate">
              <Input
                id="taxRate"
                value={values.taxRate}
                onChange={(e) => set("taxRate", e.target.value)}
                inputMode="decimal"
                className="h-9 font-mono"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {GST_SLABS.map((slab) => (
                  <Button
                    key={slab}
                    type="button"
                    size="sm"
                    variant={
                      values.taxRate === String(slab) ? "default" : "outline"
                    }
                    onClick={() => set("taxRate", String(slab))}
                  >
                    {slab}%
                  </Button>
                ))}
              </div>
              <Help>Any rate is allowed; these are the usual GST slabs.</Help>
            </FormField>

            <div className="space-y-4">
              <FormField label="Selling price" id="salePrice">
                <Input
                  id="salePrice"
                  value={values.salePrice}
                  onChange={(e) => set("salePrice", e.target.value)}
                  inputMode="decimal"
                  className="h-9 font-mono"
                />
                <Help>Amount in ₹, up to 2 decimals.</Help>
              </FormField>

              <FormField label="Cost price" id="costPrice">
                <Input
                  id="costPrice"
                  value={values.costPrice}
                  onChange={(e) => set("costPrice", e.target.value)}
                  inputMode="decimal"
                  className="h-9 font-mono"
                />
                <Help>Amount in ₹, up to 4 decimals.</Help>
              </FormField>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-elevation-1">
        <CardHeader>
          <CardTitle className="text-xl">Stock</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label="Reorder level" id="reorderLevel">
            <Input
              id="reorderLevel"
              value={values.reorderLevel}
              onChange={(e) => set("reorderLevel", e.target.value)}
              inputMode="decimal"
              className="h-9 font-mono"
            />
            <Help>Warn when stock on hand falls to this quantity.</Help>
          </FormField>
        </CardContent>
      </Card>

      {customFields.length > 0 && (
        <Card className="shadow-elevation-1">
          <CardHeader>
            <CardTitle className="text-xl">Extra details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <CustomFieldInputs
              fields={customFields}
              values={custom}
              onChange={(key, value) => setCustom((c) => ({ ...c, [key]: value }))}
            />
          </CardContent>
        </Card>
      )}

      {errors.length > 0 && (
        <ul className="space-y-1 text-xs text-destructive">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-3 border-t border-border bg-background/95 pb-4 pt-4 sm:flex-row sm:items-center sm:justify-between sticky bottom-0 backdrop-blur-sm">
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending
              ? "Saving…"
              : mode === "create"
                ? "Add item"
                : "Save changes"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => router.push("/items")}
          >
            Cancel
          </Button>
        </div>
        {archiveAction ?? null}
      </div>
    </form>
  );
}
