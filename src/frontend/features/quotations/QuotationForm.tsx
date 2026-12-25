"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { saveQuotationAction } from "@/backend/modules/quotations/actions";
import type { QuotationPreview, QuotationView, SaveQuotationInput } from "@/backend/modules/quotations/schema";
import type { CustomerOption } from "@/backend/modules/sales/schema";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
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
import { failMessage, NOT_SAVED, searchCustomers } from "@/frontend/features/sales/lookups";
import { StateCombobox } from "@/frontend/features/sales/StateCombobox";
import { TotalsRows } from "@/frontend/features/sales/Totals";
import { usePreview } from "@/frontend/features/sales/use-preview";

type Draft = {
  customer: CustomerOption | null;
  quoteDate: string;
  validUntil: string;
  buyerStateCode: string;
  note: string;
  lines: DraftLine[];
};

function toDraft(q: QuotationView | null, today: string): Draft {
  if (!q) return { customer: null, quoteDate: today, validUntil: "", buyerStateCode: "", note: "", lines: [emptyLine("l0")] };
  const b = q.buyer;
  return {
    customer: { id: b.contactId, name: b.name, gstin: b.gstin, stateCode: b.stateCode, stateName: b.stateName, address: b.address },
    quoteDate: q.quoteDate,
    validUntil: q.validUntil ?? "",
    buyerStateCode: b.stateCode ?? "",
    note: q.note ?? "",
    lines: q.lines.map((l) => ({
      key: `l${l.lineNo}`,
      // A quotation says nothing about stock; the service checks whole numbers on save.
      item: { id: l.itemId, name: l.itemName, unit: l.unitName, wholeNumbers: false, tracksStock: true },
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      taxRate: l.taxRate,
    })),
  };
}

async function ask(input: SaveQuotationInput) {
  const res = await saveQuotationAction({ ...input, dryRun: true });
  return res.ok ? { ok: true as const, data: res.data.preview! } : res;
}

export function QuotationForm({ quotation, today }: { quotation: QuotationView | null; today: string }) {
  const router = useRouter();
  const [baseline] = useState(() => toDraft(quotation, today));
  const [draft, setDraft] = useState(baseline);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  useLeaveGuard(pending);
  // One per intended new quotation, kept across retries so it is never saved twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const customer = draft.customer;
  const priced = draft.lines.filter(isComplete);
  const header = {
    contactId: customer?.id ?? "",
    quoteDate: draft.quoteDate,
    validUntil: draft.validUntil,
    buyerStateCode: draft.buyerStateCode || undefined,
    note: draft.note,
  };
  const { result, calculating, retry } = usePreview<SaveQuotationInput, QuotationPreview>(
    ask,
    customer && priced.length ? { ...header, lines: priced.map(lineInput) } : null,
    priced.map((l) => l.key)
  );
  const preview = result?.preview ?? null;
  const shown = { ...(result?.error && !calculating ? fieldErrors(result.error, result.sentKeys) : {}), ...errors };
  const totals = priced.length && preview?.lines.length ? preview.totals : null;
  const amounts = Object.fromEntries((preview?.lines ?? []).map((l, i) => [result!.sentKeys[i], l.lineTotal]));
  const supplyType = preview?.supplyType ?? quotation?.supplyType ?? "INTRA";

  function edit(patch: Partial<Draft>, ...cleared: string[]) {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !cleared.some((c) => key === c || key.startsWith(`${c}.`)))));
  }

  function save() {
    if (sending.current || stale) return;
    sending.current = true;
    const lines = draft.lines.filter((l) => !isBlank(l));
    startTransition(async () => {
      try {
        const self = quotation ? { id: quotation.id, version: quotation.version } : { requestId };
        const res = await saveQuotationAction({ ...self, ...header, lines: lines.map(lineInput) });
        if (!res.ok) {
          const { code } = res.error;
          if (code === "KEY_REUSED") setRequestId(crypto.randomUUID());
          if (code === "STALE") return setStale(true);
          toast.error(failMessage(res.error), { id: "quotation-form" });
          const found = fieldErrors(res.error, lines.map((l) => l.key));
          if (code !== "RETRY" && Object.keys(found).length > 0) setErrors(found);
          return;
        }
        toast.success("Quotation saved.", { id: "quotation-form" });
        router.push(`/quotations/${res.data.quotation!.id}`);
      } catch {
        toast.error(NOT_SAVED);
      } finally {
        sending.current = false;
      }
    });
  }

  const back = quotation ? `/quotations/${quotation.id}` : "/quotations";

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {quotation && <RecordName name={quotation.number} />}
      <PageHeader title={quotation ? `Edit quotation ${quotation.number}` : "New quotation"} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <FormSection title="Customer and quotation">
            <FormField
              label="Customer"
              required
              id="contactId"
              wide
              error={shown.contactId}
              hint={customer ? (customer.gstin ? `GSTIN ${customer.gstin}${customer.stateName ? ` · ${customer.stateName}` : ""}` : "No GSTIN on file") : undefined}
            >
              <SearchCombobox<CustomerOption>
                id="contactId"
                value={customer}
                onChange={(c) => edit({ customer: c, buyerStateCode: c?.stateCode ?? "" }, "contactId", "buyerStateCode")}
                search={searchCustomers}
                empty={(q) =>
                  q ? (
                    "No customers match."
                  ) : (
                    <span>
                      No customers yet.{" "}
                      <Link href="/contacts/new?type=CUSTOMER" target="_blank" className="text-primary underline-offset-4 hover:underline">
                        Add a customer
                      </Link>
                    </span>
                  )
                }
                placeholder="Search customers"
                aria-invalid={Boolean(shown.contactId) || undefined}
                autoFocus={!quotation}
                className="h-11 w-full sm:h-9"
              />
            </FormField>
            <FormField label="Quotation date" required id="quoteDate" error={shown.quoteDate}>
              <Input id="quoteDate" type="date" value={draft.quoteDate} onChange={(e) => edit({ quoteDate: e.target.value }, "quoteDate")} aria-invalid={Boolean(shown.quoteDate) || undefined} className="h-11 sm:h-9" />
            </FormField>
            <FormField label="Valid until" optional id="validUntil" error={shown.validUntil} hint="Blank: no end date.">
              <Input
                id="validUntil"
                type="date"
                value={draft.validUntil}
                min={draft.quoteDate}
                onChange={(e) => edit({ validUntil: e.target.value }, "validUntil")}
                aria-invalid={Boolean(shown.validUntil) || undefined}
                className="h-11 sm:h-9"
              />
            </FormField>
            <FormField
              label="Customer's state"
              required
              id="buyerStateCode"
              error={shown.buyerStateCode}
              hint={!customer ? "Choose a customer first." : customer.gstin ? "Set from the customer's GSTIN." : "Decides CGST + SGST or IGST."}
            >
              <StateCombobox
                value={draft.buyerStateCode}
                onChange={(code) => edit({ buyerStateCode: code }, "buyerStateCode")}
                disabled={!customer || Boolean(customer.gstin)}
                invalid={Boolean(shown.buyerStateCode)}
              />
            </FormField>
            <FormField label="Note" optional id="note" error={shown.note} wide hint="Printed on the quotation.">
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
          />
        </div>

        <div>
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Totals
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
                  <TotalsRows totals={totals} supplyType={supplyType} provisional={Boolean(totals) && preview?.supplyTypeKnown === false} />
                </div>
              )}
              {!priced.length && <p className="text-xs text-muted-foreground">Totals appear once a customer and a line with an item and quantity are filled in.</p>}
            </CardContent>
          </Card>
        </div>
      </div>

      {stale && (
        <Alert role="alert">
          <AlertTitle>This quotation changed</AlertTitle>
          <AlertDescription>
            Someone else changed it while you were editing. Reload to see the changes. Your edits here will be lost.
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => window.location.reload()}>
              Reload quotation
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => (dirty ? setLeaving(true) : router.push(listUrl(back)))}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || stale}>
          {pending ? "Saving…" : "Save quotation"}
        </Button>
      </div>

      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Leave without saving?"
        description="Your changes to this quotation will be lost."
        cancelLabel="Keep editing"
        confirmLabel="Leave"
        onConfirm={() => router.push(listUrl(back))}
      />
    </form>
  );
}
