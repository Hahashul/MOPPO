"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { InfoIcon } from "lucide-react";
import { toast } from "sonner";
import { getCompanyProfileAction, updateCompanyProfileAction } from "@/backend/modules/company/actions";
import type { CompanyProfile, GstRegistrationValue } from "@/backend/modules/company/schema";
import { GST_STATES, stateCodeOf } from "@/backend/lib/gstin";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/frontend/components/ui/combobox";
import { Input } from "@/frontend/components/ui/input";
import { Textarea } from "@/frontend/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { FormField } from "@/frontend/components/moppo/form-field";
import { FormSection } from "@/frontend/components/moppo/form-layout";
import { PageHeader } from "@/frontend/components/moppo/page-header";

type Values = {
  name: string;
  gstRegistration: GstRegistrationValue | "";
  stateCode: string;
  gstin: string;
  addressLine: string;
  city: string;
  pincode: string;
  phone: string;
  email: string;
  invoicePrefix: string;
  invoiceFooter: string;
};

const REGISTRATIONS: { value: GstRegistrationValue; label: string }[] = [
  { value: "REGULAR", label: "Regular" },
  { value: "COMPOSITION", label: "Composition" },
  { value: "UNREGISTERED", label: "Not registered" },
];
const REGISTRATION_LABELS = Object.fromEntries(REGISTRATIONS.map((r) => [r.value, r.label]));

// A-Z for the person choosing; GST_STATES itself is keyed by code.
const STATES = Object.entries(GST_STATES)
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name));
type State = (typeof STATES)[number];

const NO_CREDIT = "You can't claim GST on purchase bills. The GST you pay is added to item cost.";
const MEANING: Record<GstRegistrationValue | "", string> = {
  "": "Choose a registration type to see what it changes.",
  REGULAR: "GST on purchase bills is input tax credit. Item cost leaves GST out.",
  COMPOSITION: NO_CREDIT,
  UNREGISTERED: NO_CREDIT,
};

const FIELDS = ["name", "gstRegistration", "stateCode", "gstin", "addressLine", "city", "pincode", "phone", "email", "invoicePrefix", "invoiceFooter"] as const;

// 44px controls on a phone, the usual 36px from sm up.
const CONTROL = "h-11 sm:h-9";

const toValues = (p: CompanyProfile): Values => ({
  name: p.name,
  gstRegistration: p.gstRegistration ?? "",
  stateCode: p.stateCode ?? "",
  gstin: p.gstin ?? "",
  addressLine: p.addressLine ?? "",
  city: p.city ?? "",
  pincode: p.pincode ?? "",
  phone: p.phone ?? "",
  email: p.email ?? "",
  invoicePrefix: p.invoicePrefix ?? "",
  invoiceFooter: p.invoiceFooter ?? "",
});

function RegistrationCard({ registration }: { registration: GstRegistrationValue | "" }) {
  return (
    <Card className="lg:sticky lg:top-20">
      <CardHeader>
        <CardTitle>Your registration</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        <p>{MEANING[registration]}</p>
        <p>Changing it affects bills received afterwards. Earlier bills keep the registration they were filed under.</p>
      </CardContent>
    </Card>
  );
}

/** Cards in reading order; from lg the registration card takes the right column beside all three. */
function CompanyLayout({ registration, business, gst, address, invoices }: { registration: GstRegistrationValue | ""; business: ReactNode; gst: ReactNode; address: ReactNode; invoices: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="lg:col-start-1">{business}</div>
      <div className="lg:col-start-1">{gst}</div>
      <div className="lg:col-start-2 lg:row-span-4 lg:row-start-1">
        <RegistrationCard registration={registration} />
      </div>
      <div className="lg:col-start-1">{address}</div>
      <div className="lg:col-start-1">{invoices}</div>
    </div>
  );
}

function Notice({ canEdit }: { canEdit: boolean }) {
  return (
    <Alert>
      <InfoIcon />
      <AlertTitle>{canEdit ? "Finish your GST details" : "GST details are missing"}</AlertTitle>
      <AlertDescription>
        {canEdit
          ? "Choose a registration type and a state (and a GSTIN if you have one). Until then, purchase bills can be saved as drafts but not received."
          : "An owner or admin needs to add them before purchase bills can be received."}
      </AlertDescription>
    </Alert>
  );
}

const HEADER = {
  title: "Company",
  caption: "Your business name, GST registration and address. Purchase bills use these details.",
};

export function CompanyForm({ initial }: { initial: CompanyProfile }) {
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState<Values>(() => toValues(initial));
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [stale, setStale] = useState(false);
  const [pending, startTransition] = useTransition();
  // Blocks repeat clicks before the re-render disables the button: one request per Save.
  const sending = useRef(false);

  const base = toValues(saved);
  const dirty = FIELDS.some((k) => values[k] !== base[k]);
  const gstinRequired = values.gstRegistration === "REGULAR" || values.gstRegistration === "COMPOSITION";

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function setGstin(raw: string) {
    const gstin = raw.toUpperCase().replace(/\s/g, "");
    const fromGstin = stateCodeOf(gstin);
    setValues((v) => ({ ...v, gstin, stateCode: v.stateCode || fromGstin || "" }));
    setErrors((e) => ({ ...e, gstin: undefined, stateCode: undefined }));
  }

  // Props that tie an input to the message under it.
  const invalid = (id: keyof Values) => (errors[id] ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {});

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current || !dirty || stale) return;
    sending.current = true;
    startTransition(async () => {
      try {
        const res = await updateCompanyProfileAction({
          ...values,
          gstRegistration: values.gstRegistration as GstRegistrationValue,
          updatedAt: saved.updatedAt,
        });
        if (res.ok) {
          setSaved(res.data.profile);
          setValues(toValues(res.data.profile));
          setErrors({});
          if (res.data.changed) toast.success("Company details saved.", { id: "company-form" });
          return;
        }
        const { code, message, field } = res.error;
        if (code === "STALE") setStale(true);
        else if (code === "FORBIDDEN") toast.error("Only owners and admins can change company details.", { id: "company-form" });
        else if (code === "RETRY") toast.error("Not saved. Try again.", { id: "company-form" });
        else if (code === "INVALID_INPUT" && (FIELDS as readonly string[]).includes(field ?? "")) {
          // The state and GSTIN clash is one problem with two fields.
          const clash = field === "gstin" && message.includes("but the state is");
          setErrors({ [field!]: message, ...(clash ? { stateCode: message } : {}) });
          toast.error("Not saved. Check the marked fields.", { id: "company-form" });
          document.getElementById(field!)?.focus();
        } else toast.error(message, { id: "company-form" });
      } catch {
        toast.error("Not saved. Try again.", { id: "company-form" });
      } finally {
        sending.current = false;
      }
    });
  }

  function reload() {
    startTransition(async () => {
      try {
        const res = await getCompanyProfileAction();
        if (!res.ok) throw new Error(res.error.message);
        setSaved(res.data);
        setValues(toValues(res.data));
        setErrors({});
        setStale(false);
      } catch {
        toast.error("Couldn't reload. Check your connection and try again.", { id: "company-form" });
      }
    });
  }

  const gstinHint = !values.gstRegistration
    ? "Choose a registration type first."
    : gstinRequired
      ? "Required. The first two digits are your state's code."
      : "Add it only if you have one.";
  const selectedState = STATES.find((s) => s.code === values.stateCode) ?? null;

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <PageHeader {...HEADER} />
      {!saved.complete && <Notice canEdit />}
      <CompanyLayout
        registration={values.gstRegistration}
        business={
          <FormSection title="Business">
            <FormField label="Business name" required id="name" error={errors.name} wide>
              <Input id="name" value={values.name} onChange={(e) => set("name", e.target.value)} autoFocus className={CONTROL} {...invalid("name")} />
            </FormField>
            <FormField label="Phone" optional id="phone" error={errors.phone}>
              <Input id="phone" type="tel" value={values.phone} onChange={(e) => set("phone", e.target.value)} className={CONTROL} {...invalid("phone")} />
            </FormField>
            <FormField label="Email" optional id="email" error={errors.email}>
              <Input id="email" type="email" value={values.email} onChange={(e) => set("email", e.target.value)} className={CONTROL} {...invalid("email")} />
            </FormField>
          </FormSection>
        }
        gst={
          <FormSection title="GST">
            <FormField label="GST registration" required id="gstRegistration" error={errors.gstRegistration}>
              <Select value={values.gstRegistration} onValueChange={(v) => set("gstRegistration", (v ?? "") as Values["gstRegistration"])}>
                <SelectTrigger id="gstRegistration" className="w-full data-[size=default]:h-11 sm:data-[size=default]:h-9" size="default" {...invalid("gstRegistration")}>
                  <SelectValue placeholder="Choose a type">{(v: string) => REGISTRATION_LABELS[v] ?? "Choose a type"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {REGISTRATIONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="State" required id="stateCode" hint="Decides CGST + SGST or IGST on purchase bills." error={errors.stateCode}>
              <Combobox
                items={STATES}
                value={selectedState}
                onValueChange={(s: State | null) => set("stateCode", s?.code ?? "")}
                itemToStringLabel={(s: State) => s.name}
                isItemEqualToValue={(a: State, b: State) => a.code === b.code}
              >
                <ComboboxInput id="stateCode" placeholder="Choose a state" className={`${CONTROL} w-full`} {...invalid("stateCode")} />
                <ComboboxContent>
                  <ComboboxEmpty>No state matches.</ComboboxEmpty>
                  <ComboboxList>
                    {(s: State) => (
                      <ComboboxItem key={s.code} value={s}>
                        <span className="min-w-0 flex-1 truncate">{s.name}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">{s.code}</span>
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            </FormField>
            <FormField label="GSTIN" required={gstinRequired} optional={values.gstRegistration === "UNREGISTERED"} id="gstin" hint={gstinHint} error={errors.gstin} wide>
              <Input
                id="gstin"
                value={values.gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="e.g. 27ABCDE1234F1Z5"
                autoComplete="off"
                className={`${CONTROL} font-mono sm:max-w-xs`}
                {...invalid("gstin")}
              />
            </FormField>
          </FormSection>
        }
        invoices={
          <FormSection title="Invoices">
            <FormField label="Invoice prefix" optional id="invoicePrefix" hint="1 to 3 letters or digits. Numbers read PREFIX/2026-27/0001. Blank uses INV. Applies to invoices issued afterwards." error={errors.invoicePrefix}>
              <Input id="invoicePrefix" value={values.invoicePrefix} onChange={(e) => set("invoicePrefix", e.target.value.toUpperCase().replace(/\s/g, ""))} maxLength={3} autoComplete="off" placeholder="INV" className={`${CONTROL} font-mono sm:max-w-40`} {...invalid("invoicePrefix")} />
            </FormField>
            <FormField label="Invoice footer" optional id="invoiceFooter" hint="Printed at the bottom of every invoice, up to 300 characters." error={errors.invoiceFooter} wide>
              <Textarea id="invoiceFooter" rows={3} maxLength={300} value={values.invoiceFooter} onChange={(e) => set("invoiceFooter", e.target.value)} {...invalid("invoiceFooter")} />
            </FormField>
          </FormSection>
        }
        address={
          <FormSection title="Address">
            <FormField label="Address" optional id="addressLine" error={errors.addressLine} wide>
              <Input id="addressLine" value={values.addressLine} onChange={(e) => set("addressLine", e.target.value)} className={CONTROL} {...invalid("addressLine")} />
            </FormField>
            <FormField label="City" optional id="city" error={errors.city}>
              <Input id="city" value={values.city} onChange={(e) => set("city", e.target.value)} className={CONTROL} {...invalid("city")} />
            </FormField>
            <FormField label="Pincode" optional id="pincode" error={errors.pincode}>
              <Input id="pincode" inputMode="numeric" value={values.pincode} onChange={(e) => set("pincode", e.target.value)} className={CONTROL} {...invalid("pincode")} />
            </FormField>
          </FormSection>
        }
      />

      {stale && (
        <Alert>
          <AlertTitle>These details changed</AlertTitle>
          <AlertDescription>
            Someone else saved changes while you were editing. Reload to see them. Your edits here will be lost.
            <Button type="button" variant="outline" size="sm" className="mt-3" disabled={pending} onClick={reload}>
              Reload details
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/settings" />}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !dirty || stale}>
          {pending && !stale ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

/** STAFF: the same details, read only. */
export function CompanyDetails({ profile }: { profile: CompanyProfile }) {
  const registration = profile.gstRegistration ?? "";
  return (
    <div className="space-y-6">
      <PageHeader {...HEADER} />
      <p className="text-sm text-muted-foreground">Only owners and admins can change these details.</p>
      {!profile.complete && <Notice canEdit={false} />}
      <CompanyLayout
        registration={registration}
        business={
          <Card>
            <CardHeader>
              <CardTitle>Business</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Business name", value: profile.name, wide: true },
                  { label: "Phone", value: profile.phone },
                  { label: "Email", value: profile.email },
                ]}
              />
            </CardContent>
          </Card>
        }
        gst={
          <Card>
            <CardHeader>
              <CardTitle>GST</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "GST registration", value: registration ? REGISTRATION_LABELS[registration] : "Not set" },
                  { label: "State", value: profile.stateName && `${profile.stateName} (${profile.stateCode})` },
                  { label: "GSTIN", value: profile.gstin && <span className="font-mono">{profile.gstin}</span>, wide: true },
                ]}
              />
            </CardContent>
          </Card>
        }
        invoices={
          <Card>
            <CardHeader>
              <CardTitle>Invoices</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Invoice prefix", value: profile.invoicePrefix ?? "INV" },
                  { label: "Invoice footer", value: profile.invoiceFooter, wide: true },
                ]}
              />
            </CardContent>
          </Card>
        }
        address={
          <Card>
            <CardHeader>
              <CardTitle>Address</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Address", value: profile.addressLine, wide: true },
                  { label: "City", value: profile.city },
                  { label: "Pincode", value: profile.pincode },
                ]}
              />
            </CardContent>
          </Card>
        }
      />
    </div>
  );
}
