"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createContactAction,
  setContactActiveAction,
  updateContactAction,
} from "@/backend/modules/contacts/actions";
import type { ContactFormValues } from "@/backend/modules/contacts/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";
import { CustomFieldInputs, type CustomFieldDef, type CustomValues } from "@/frontend/features/custom-fields/CustomFieldInputs";
import { FormField } from "@/frontend/components/ui/moppo/form-field";
import { CONTACT_TYPE_LABELS } from "./labels";

type Props = {
  mode: "create" | "edit";
  contactId?: string;
  isActive?: boolean;
  canArchive?: boolean;
  initial: ContactFormValues;
  initialCustom: CustomValues;
  customFields: CustomFieldDef[];
};

export function ContactForm({
  mode,
  contactId,
  isActive = true,
  canArchive = false,
  initial,
  initialCustom,
  customFields,
}: Props) {
  const router = useRouter();
  const [values, setValues] = useState<ContactFormValues>(initial);
  const [custom, setCustom] = useState<CustomValues>(initialCustom);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  function set<K extends keyof ContactFormValues>(
    key: K,
    value: ContactFormValues[K]
  ) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res =
        mode === "create"
          ? await createContactAction(values, custom)
          : await updateContactAction(contactId!, values, custom);
      if ("errors" in res) {
        setErrors(res.errors);
        if (res.errors.length > 0) toast.error(res.errors[0]);
      } else {
        toast.success(mode === "create" ? "Contact added." : "Contact saved.");
        router.push("/contacts");
      }
    });
  }

  function toggleArchive() {
    startTransition(async () => {
      const res = await setContactActiveAction(contactId!, !isActive);
      if ("errors" in res) {
        setErrors(res.errors);
        if (res.errors.length > 0) toast.error(res.errors[0]);
      } else {
        toast.success(isActive ? "Contact archived." : "Contact restored.");
        router.push("/contacts");
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Basic details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Type" required>
              <Select
                value={values.type}
                onValueChange={(v) => set("type", v as ContactFormValues["type"])}
              >
                <SelectTrigger className="h-9 w-full" size="default">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(CONTACT_TYPE_LABELS).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Name" required>
              <Input
                id="name"
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
                required
                autoFocus
                className="h-9"
              />
            </FormField>
            <FormField label="Phone">
              <Input
                id="phone"
                value={values.phone}
                onChange={(e) => set("phone", e.target.value)}
                className="h-9"
              />
            </FormField>
            <FormField label="Email">
              <Input
                id="email"
                type="email"
                value={values.email}
                onChange={(e) => set("email", e.target.value)}
                className="h-9"
              />
            </FormField>
            <FormField label="GSTIN / Tax ID">
              <Input
                id="taxId"
                value={values.taxId}
                onChange={(e) => set("taxId", e.target.value)}
                className="h-9"
              />
            </FormField>
            <FormField label="Code (optional)">
              <Input
                id="code"
                value={values.code}
                onChange={(e) => set("code", e.target.value)}
                placeholder="e.g. DLR-001"
                className="h-9"
              />
            </FormField>
            {values.type !== "SUPPLIER" && (
              <>
                <FormField label="Customer group (optional)">
                  <Input
                    id="segment"
                    value={values.segment}
                    onChange={(e) => set("segment", e.target.value)}
                    placeholder="e.g. Dealer"
                    className="h-9"
                  />
                </FormField>
                <FormField label="Credit limit">
                  <Input
                    id="creditLimit"
                    type="number"
                    min="0"
                    step="any"
                    value={values.creditLimit}
                    onChange={(e) => set("creditLimit", e.target.value)}
                    className="h-9"
                  />
                </FormField>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Address</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <FormField label="Street address">
                <Input
                  id="addressLine"
                  value={values.addressLine}
                  onChange={(e) => set("addressLine", e.target.value)}
                  className="h-9"
                />
              </FormField>
            </div>
            <FormField label="City">
              <Input id="city" value={values.city} onChange={(e) => set("city", e.target.value)} className="h-9" />
            </FormField>
            <FormField label="State">
              <Input id="state" value={values.state} onChange={(e) => set("state", e.target.value)} className="h-9" />
            </FormField>
            <FormField label="Pincode">
              <Input id="pincode" value={values.pincode} onChange={(e) => set("pincode", e.target.value)} className="h-9" />
            </FormField>
          </div>
        </CardContent>
      </Card>

      {customFields.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Extra details</CardTitle>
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : mode === "create" ? "Add contact" : "Save changes"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => router.push("/contacts")}
          >
            Cancel
          </Button>
        </div>
        {mode === "edit" && canArchive && (
          <Button type="button" variant="destructive" disabled={pending} onClick={toggleArchive}>
            {isActive ? "Archive contact" : "Restore contact"}
          </Button>
        )}
      </div>
    </form>
  );
}
