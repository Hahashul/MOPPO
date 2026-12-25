"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { saveChallanAction, searchChallanItemsAction, searchChallanPartiesAction } from "@/backend/modules/challans/actions";
import { CHALLAN_PURPOSES, type ChallanPreview, type ChallanPurpose, type ChallanView, type SaveChallanInput } from "@/backend/modules/challans/schema";
import type { CustomerOption } from "@/backend/modules/sales/schema";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { FormSection } from "@/frontend/components/moppo/form-layout";
import { listUrl } from "@/frontend/components/moppo/last-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { emptyLine, fieldErrors, isBlank, isComplete, lineInput, type DraftLine } from "@/frontend/features/sales/draft";
import { LineEditor } from "@/frontend/features/sales/LineEditor";
import { failMessage, NOT_SAVED } from "@/frontend/features/sales/lookups";
import { StateCombobox } from "@/frontend/features/sales/StateCombobox";
import { TotalsRows } from "@/frontend/features/sales/Totals";
import { usePreview } from "@/frontend/features/sales/use-preview";
import { PURPOSE_LABEL } from "./labels";

type Draft = {
  party: CustomerOption | null;
  purpose: ChallanPurpose | "";
  challanDate: string;
  buyerStateCode: string;
  vehicle: string;
  transporter: string;
  note: string;
  lines: DraftLine[];
};

function toDraft(c: ChallanView | null, today: string): Draft {
  if (!c) return { party: null, purpose: "", challanDate: today, buyerStateCode: "", vehicle: "", transporter: "", note: "", lines: [emptyLine("l0")] };
  const b = c.buyer;
  return {
    party: { id: b.contactId, name: b.name, gstin: b.gstin, stateCode: b.stateCode, stateName: b.stateName, address: b.address },
    purpose: c.purpose,
    challanDate: c.challanDate,
    buyerStateCode: b.stateCode ?? "",
    vehicle: c.vehicle ?? "",
    transporter: c.transporter ?? "",
    note: c.note ?? "",
    lines: c.lines.map((l) => ({
      key: `l${l.lineNo}`,
      // A challan says nothing about stock; the service checks whole numbers on save.
      item: { id: l.itemId, name: l.itemName, unit: l.unitName, wholeNumbers: false, tracksStock: true },
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      taxRate: l.taxRate,
    })),
  };
}

async function searchParties(q: string) {
  const res = await searchChallanPartiesAction({ q });
  return res.ok ? res.data : [];
}

async function searchItems(q: string) {
  const res = await searchChallanItemsAction({ q });
  return res.ok ? res.data : [];
}

async function ask(input: SaveChallanInput) {
  const res = await saveChallanAction({ ...input, dryRun: true });
  return res.ok ? { ok: true as const, data: res.data.preview! } : res;
}

export function ChallanForm({ challan, today }: { challan: ChallanView | null; today: string }) {
  const router = useRouter();
  const [baseline] = useState(() => toDraft(challan, today));
  const [draft, setDraft] = useState(baseline);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  useLeaveGuard(pending);
  // One per intended new challan, kept across retries so it is never saved twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const party = draft.party;
  const fromGstin = Boolean(party?.gstin);
  const stateCode = fromGstin ? (party?.stateCode ?? "") : draft.buyerStateCode || (party?.stateCode ?? "");
  const priced = draft.lines.filter(isComplete);
  const header = {
    contactId: party?.id ?? "",
    purpose: draft.purpose as ChallanPurpose,
    challanDate: draft.challanDate,
    buyerStateCode: stateCode || undefined,
    vehicle: draft.vehicle,
    transporter: draft.transporter,
    note: draft.note,
  };
  const { result, calculating, retry } = usePreview<SaveChallanInput, ChallanPreview>(
    ask,
    draft.purpose && priced.length ? { ...header, lines: priced.map(lineInput) } : null,
    priced.map((l) => l.key)
  );
  const preview = result?.preview ?? null;
  const shown = { ...(result?.error && !calculating ? fieldErrors(result.error, result.sentKeys) : {}), ...errors };
  const totals = priced.length && preview?.lines.length ? preview.totals : null;
  const amounts = Object.fromEntries((preview?.lines ?? []).map((l, i) => [result!.sentKeys[i], l.lineTotal]));

  function edit(patch: Partial<Draft>, ...cleared: string[]) {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !cleared.some((c) => key === c || key.startsWith(`${c}.`)))));
  }

  function save() {
    if (sending.current || stale) return;
    if (!draft.purpose) return setErrors({ purpose: "Choose why the goods are leaving." });
    sending.current = true;
    const lines = draft.lines.filter((l) => !isBlank(l));
    startTransition(async () => {
      try {
        const self = challan ? { id: challan.id, version: challan.version } : { requestId };
        const res = await saveChallanAction({ ...self, ...header, lines: lines.map(lineInput) });
        if (!res.ok) {
          if (res.error.code === "STALE") return setStale(true);
          toast.error(failMessage(res.error), { id: "challan-form" });
          const found = fieldErrors(res.error, lines.map((l) => l.key));
          if (res.error.code !== "RETRY" && Object.keys(found).length > 0) setErrors(found);
          return;
        }
        toast.success("Challan saved.", { id: "challan-form" });
        router.push(`/challans/${res.data.challan!.id}`);
      } catch {
        toast.error(NOT_SAVED);
      } finally {
        sending.current = false;
      }
    });
  }

  const back = challan ? `/challans/${challan.id}` : "/challans";
  const text = (key: "vehicle" | "transporter", label: string, max: number) => (
    <FormField label={label} optional id={key} error={shown[key]}>
      <Input id={key} maxLength={max} value={draft[key]} onChange={(e) => edit({ [key]: e.target.value }, key)} className="h-11 sm:h-9" />
    </FormField>
  );

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {challan && <RecordName name={challan.number} />}
      <PageHeader title={challan ? `Edit challan ${challan.number}` : "New delivery challan"} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <FormSection title="Where and why">
            <FormField label="Send to" required id="contactId" wide error={shown.contactId} hint={party ? (party.gstin ? `GSTIN ${party.gstin}` : "No GSTIN on file") : "A customer or a supplier."}>
              <SearchCombobox<CustomerOption>
                id="contactId"
                value={party}
                onChange={(p) => edit({ party: p, buyerStateCode: "" }, "contactId", "buyerStateCode")}
                search={searchParties}
                empty={(q) =>
                  q ? (
                    "No contacts match."
                  ) : (
                    <Link href="/contacts/new" target="_blank" className="text-primary underline-offset-4 hover:underline">
                      Add a contact
                    </Link>
                  )
                }
                placeholder="Search contacts"
                aria-invalid={Boolean(shown.contactId) || undefined}
                autoFocus={!challan}
                className="h-11 w-full sm:h-9"
              />
            </FormField>
            <FormField label="Purpose" required id="purpose" error={shown.purpose}>
              <Select value={draft.purpose} onValueChange={(v) => edit({ purpose: (v ?? "") as ChallanPurpose }, "purpose")}>
                <SelectTrigger id="purpose" aria-invalid={Boolean(shown.purpose) || undefined} className="w-full data-[size=default]:h-11 sm:data-[size=default]:h-9" size="default">
                  <SelectValue placeholder="Choose why">{(v: ChallanPurpose) => PURPOSE_LABEL[v] ?? "Choose why"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {CHALLAN_PURPOSES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {PURPOSE_LABEL[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Challan date" required id="challanDate" error={shown.challanDate}>
              <Input id="challanDate" type="date" value={draft.challanDate} onChange={(e) => edit({ challanDate: e.target.value }, "challanDate")} aria-invalid={Boolean(shown.challanDate) || undefined} className="h-11 sm:h-9" />
            </FormField>
            <FormField label="State the goods go to" id="buyerStateCode" error={shown.buyerStateCode} hint={fromGstin ? "Set from the GSTIN." : "Decides CGST + SGST or IGST."}>
              <StateCombobox value={stateCode} onChange={(code) => edit({ buyerStateCode: code }, "buyerStateCode")} disabled={!party || fromGstin} invalid={Boolean(shown.buyerStateCode)} />
            </FormField>
            {text("vehicle", "Vehicle number", 30)}
            {text("transporter", "Transporter", 120)}
            <FormField label="Note" optional id="note" error={shown.note} wide hint="Printed on the challan.">
              <Textarea id="note" rows={2} maxLength={500} value={draft.note} onChange={(e) => edit({ note: e.target.value }, "note")} />
            </FormField>
          </FormSection>

          <LineEditor
            lines={draft.lines}
            onChange={(lines, changed) => edit({ lines }, "lines", ...(changed ? [changed] : []))}
            amounts={priced.length ? amounts : {}}
            calculating={calculating}
            errors={shown}
            error={shown.lines}
            search={searchItems}
          />
        </div>

        <div>
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Value
                {calculating && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Working out the totals" />}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {result?.failed && !calculating ? (
                <div className="text-sm">
                  <p className="text-muted-foreground">Couldn&apos;t work out the totals.</p>
                  <Button type="button" variant="ghost" size="sm" onClick={retry}>
                    Try again
                  </Button>
                </div>
              ) : (
                <div className={calculating ? "opacity-50" : undefined} aria-live="polite">
                  <TotalsRows totals={totals} supplyType={preview?.supplyType ?? "INTRA"} provisional={preview ? !preview.supplyTypeKnown : false} />
                  {totals && preview?.ewayBillMayBeNeeded && <p className="mt-3 text-sm font-medium">E-way bill may be needed.</p>}
                </div>
              )}
              <p className="text-xs text-muted-foreground">Still counted in your stock: a challan moves no stock.</p>
              {(!draft.purpose || !priced.length) && <p className="text-xs text-muted-foreground">The value appears once a purpose and a line with an item and quantity are filled in.</p>}
            </CardContent>
          </Card>
        </div>
      </div>

      {stale && (
        <Alert role="alert">
          <AlertTitle>This challan changed</AlertTitle>
          <AlertDescription>
            Someone else changed it while you were editing. Reload to see the changes. Your edits here will be lost.
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => window.location.reload()}>
              Reload challan
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => (dirty ? setLeaving(true) : router.push(listUrl(back)))}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || stale}>
          {pending ? "Saving…" : "Save challan"}
        </Button>
      </div>

      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Leave without saving?"
        description="Your changes to this challan will be lost."
        cancelLabel="Keep editing"
        confirmLabel="Leave"
        onConfirm={() => router.push(listUrl(back))}
      />
    </form>
  );
}
