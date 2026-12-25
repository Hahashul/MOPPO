"use client";

import { listUrl } from "@/frontend/components/moppo/last-list";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createContactAction,
  updateContactAction,
} from "@/backend/modules/contacts/actions";
import type { ContactFormValues } from "@/backend/modules/contacts/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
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
import { CONTACT_TYPE_LABELS } from "./labels";

type Props = {
  mode: "create" | "edit";
  contactId?: string;
  initial: ContactFormValues;
  initialCustom: CustomValues;
  customFields: CustomFieldDef[];
};

export function ContactForm({ mode, contactId, initial, initialCustom, customFields }: Props) {
  const router = useRouter();
  const [values, setValues] = useState<ContactFormValues>(initial);
  const [custom, setCustom] = useState<CustomValues>(initialCustom);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const { leave, leaveDialog } = useLeaveGuard(pending, JSON.stringify([values, custom]) !== JSON.stringify([initial, initialCustom]));
  const backHref = contactId ? `/contacts/${contactId}` : "/contacts";

  function set<K extends keyof ContactFormValues>(key: K, value: ContactFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res =
          mode === "create"
            ? await createContactAction(values, custom)
            : await updateContactAction(contactId!, values, custom);
        if ("errors" in res) {
          setErrors(res.errors);
          // One id: a new error replaces the last, and a save clears it.
          if (res.errors.length > 0) toast.error(res.errors[0], { id: "contact-form" });
          return;
        }
        setErrors([]);
        toast.success(mode === "create" ? "Contact added." : "Contact saved.", { id: "contact-form" });
        router.push(`/contacts/${res.id}`);
      } catch {
        toast.error("Not saved. Try again.", { id: "contact-form" });
      }
    });
  }

  const isCustomer = values.type !== "SUPPLIER";

  return (
    <form onSubmit={submit}>
      <FormLayout
        summary={[
          { label: "Name", value: values.name.trim() || null, wide: true },
          { label: "Type", value: CONTACT_TYPE_LABELS[values.type], wide: true },
          ...(isCustomer
            ? [{ label: "Credit limit", value: values.creditLimit ? `₹${values.creditLimit}` : null, wide: true }]
            : []),
        ]}
      >
        <FormSection title="Details">
          <FormField label="Type" required id="type">
            <Select value={values.type} onValueChange={(v) => set("type", v as ContactFormValues["type"])}>
              <SelectTrigger id="type" className="h-9 w-full" size="default">
                <SelectValue>{(v: keyof typeof CONTACT_TYPE_LABELS) => CONTACT_TYPE_LABELS[v]}</SelectValue>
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
          <FormField label="Name" required id="name">
            <Input id="name" value={values.name} onChange={(e) => set("name", e.target.value)} required autoFocus className="h-9" />
          </FormField>
          <FormField label="Phone" id="phone">
            <Input id="phone" type="tel" value={values.phone} onChange={(e) => set("phone", e.target.value)} className="h-9" />
          </FormField>
          <FormField label="Email" id="email">
            <Input id="email" type="email" value={values.email} onChange={(e) => set("email", e.target.value)} className="h-9" />
          </FormField>
          <FormField label="GSTIN / Tax ID" id="taxId">
            <Input id="taxId" value={values.taxId} onChange={(e) => set("taxId", e.target.value)} className="h-9" />
          </FormField>
          <FormField label="Code" optional id="code" hint="Your own reference, e.g. DLR-001.">
            <Input id="code" value={values.code} onChange={(e) => set("code", e.target.value)} className="h-9" />
          </FormField>
          {isCustomer && (
            <>
              <FormField label="Customer group" optional id="segment" hint="For example dealer, retail or project.">
                <Input id="segment" value={values.segment} onChange={(e) => set("segment", e.target.value)} className="h-9" />
              </FormField>
              <FormField label="Credit limit" id="creditLimit" hint="Amount in ₹, up to 2 decimals.">
                <Input
                  id="creditLimit"
                  inputMode="decimal"
                  value={values.creditLimit}
                  onChange={(e) => set("creditLimit", e.target.value)}
                  className="h-9 tabular-nums"
                />
              </FormField>
            </>
          )}
        </FormSection>

        <FormSection title="Address">
          <FormField label="Street address" id="addressLine" wide>
            <Input id="addressLine" value={values.addressLine} onChange={(e) => set("addressLine", e.target.value)} className="h-9" />
          </FormField>
          <FormField label="City" id="city">
            <Input id="city" value={values.city} onChange={(e) => set("city", e.target.value)} className="h-9" />
          </FormField>
          <FormField label="State" id="state">
            <Input id="state" value={values.state} onChange={(e) => set("state", e.target.value)} className="h-9" />
          </FormField>
          <FormField label="Pincode" id="pincode">
            <Input id="pincode" inputMode="numeric" value={values.pincode} onChange={(e) => set("pincode", e.target.value)} className="h-9" />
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
          {pending ? "Saving…" : mode === "create" ? "Add contact" : "Save changes"}
        </Button>
      </div>
      {leaveDialog}
    </form>
  );
}
