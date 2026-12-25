"use client";

import { listUrl } from "@/frontend/components/moppo/last-list";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { getPurchaseAction, savePurchaseDraftAction } from "@/backend/modules/purchases/actions";
import type { PurchaseView, SupplierOption } from "@/backend/modules/purchases/schema";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { FormSection } from "@/frontend/components/moppo/form-layout";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { DiscardDialog } from "./bill-actions";
import { fieldErrors, isBlank, isComplete, lineInput, NO_BILL_GST, toDraft, type Draft } from "./draft";
import { OldRates } from "@/frontend/features/sales/OldRates";
import { LineEditor } from "./LineEditor";
import { failMessage, NOT_SAVED, searchSuppliers } from "./lookups";
import { ReceiveDialog, type Refusal } from "./ReceiveDialog";
import { GstMissing, TotalsRows } from "./Totals";
import { usePreview } from "./use-preview";

type Props = {
  /** The draft being edited; null for a new bill. */
  bill: PurchaseView | null;
  today: string;
  company: { complete: boolean; canEdit: boolean; stateName: string | null };
};

const SUPPLY_LABELS: Record<string, string> = { INTRA: "Same state (CGST + SGST)", INTER: "Other state (IGST)" };
const CONTROL = "h-11 sm:h-9";

// Where focus goes for a refused field, in page order.
const FIELD_IDS = ["supplierId", "billNo", "billDate", "dueDate", "note", "billCgst", "billSgst", "billIgst", "printedTotal"];

export function PurchaseForm({ bill, today, company }: Props) {
  const router = useRouter();
  const [saved, setSaved] = useState(bill);
  const [baseline, setBaseline] = useState(() => toDraft(bill, today));
  const [draft, setDraft] = useState(baseline);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Why saving is blocked until a reload (STALE) or for good (no longer a draft). */
  const [blocked, setBlocked] = useState<"stale" | "closed" | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  // One per intended new bill, kept across retries so it is never saved twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const self = saved ? { id: saved.id, version: saved.version } : { requestId };
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const priced = draft.lines.filter(isComplete);
  const { result, calculating, retry } = usePreview(
    draft.supplier || priced.length
      ? {
          ...self,
          supplierId: draft.supplier?.id ?? "",
          billNo: draft.billNo,
          billDate: draft.billDate,
          supplyType: draft.supplyType,
          printedTotal: draft.printedTotal,
          // With no priced line there is no GST to compare the bill's figures with.
          ...(priced.length ? { billCgst: draft.billCgst, billSgst: draft.billSgst, billIgst: draft.billIgst } : NO_BILL_GST),
          lines: priced.map(lineInput),
          dryRun: true,
        }
      : null,
    priced.map((l) => l.key)
  );
  const preview = result?.preview ?? null;
  const previewErrors = result?.error && !calculating ? fieldErrors(result.error, result.sentKeys) : {};
  const shown = { ...previewErrors, ...errors };
  // A preview of no lines (none complete, or one refused) has no totals to show.
  const totals = priced.length && preview?.lines.length ? preview.totals : null;
  const amounts = Object.fromEntries((preview?.lines ?? []).map((l, i) => [result!.sentKeys[i], l.lineTotal]));
  // The GSTINs decide the supply type when the service says so; then it is not the user's choice.
  // Until the service has said (the saved draft, or the preview), it stays locked.
  const known = preview?.supplyTypeDerived ?? (saved && saved.supplier.id === draft.supplier?.id ? saved.supplyTypeDerived : undefined);
  const derived = known === true;
  const supplyType = derived && preview ? preview.supplyType : draft.supplyType;
  const supplierState = draft.supplier?.stateName;
  const supplyHint = !draft.supplier
    ? "Choose a supplier first."
    : derived
      ? `Set from the GSTINs: supplier in ${supplierState}, you in ${company.stateName}.`
      : draft.supplier.gstin || known === undefined
        ? undefined
        : "This supplier has no GSTIN, so choose it yourself. An unregistered supplier usually charges no GST: set GST % to 0 on each line.";

  function edit(patch: Partial<Draft>, ...cleared: string[]) {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !cleared.some((c) => key === c || key.startsWith(`${c}.`)))));
  }

  const sentLines = () => draft.lines.filter((l) => !isBlank(l));

  function toInput() {
    return {
      ...self,
          supplierId: draft.supplier?.id ?? "",
          billNo: draft.billNo,
          billDate: draft.billDate,
          dueDate: draft.dueDate,
          supplyType: draft.supplyType,
          note: draft.note,
          printedTotal: draft.printedTotal,
          // Only the taxes this supply type has; a figure in a hidden box must not refuse the save.
          billCgst: supplyType === "INTRA" ? draft.billCgst : "",
          billSgst: supplyType === "INTRA" ? draft.billSgst : "",
          billIgst: supplyType === "INTER" ? draft.billIgst : "",
      lines: sentLines().map(lineInput),
    };
  }

  /** Puts a refusal under its fields; false when it names none. */
  function showRefused(error: Parameters<typeof fieldErrors>[0]) {
    const found = fieldErrors(error, sentLines().map((l) => l.key));
    if (error.code === "RETRY" || Object.keys(found).length === 0) return false;
    setErrors(found);
    // The message under the field can be off screen, or already there from the preview.
    toast.error(failMessage(error), { id: "purchase-form" });
    const first = FIELD_IDS.find((f) => found[f]);
    if (first) document.getElementById(first)?.focus();
    return true;
  }

  function save(thenReceive: boolean) {
    if (sending.current || blocked) return;
    // A new bill is saved only when it is received, so a refused receive leaves no draft behind.
    if (thenReceive && !saved) return setReceiving(true);
    sending.current = true;
    startTransition(async () => {
      try {
        const res = await savePurchaseDraftAction(toInput());
        if (!res.ok) {
          const { code } = res.error;
          if (code === "STALE") return setBlocked("stale");
          if (code === "WRONG_STATUS") return setBlocked("closed");
          if (!showRefused(res.error)) toast.error(failMessage(res.error));
          return;
        }
        const next = res.data.purchase!;
        const values = toDraft(next, today);
        setSaved(next);
        setBaseline(values);
        setDraft(values);
        setErrors({});
        if (!thenReceive) toast.success("Draft saved.", { id: "purchase-form" });
        if (!bill) router.replace(`/purchases/${next.id}/edit`);
        else if (thenReceive) setReceiving(true);
      } catch {
        toast.error(NOT_SAVED);
      } finally {
        sending.current = false;
      }
    });
  }

  function reload() {
    startTransition(async () => {
      try {
        const res = await getPurchaseAction(saved!.id);
        if (!res.ok) return void toast.error(failMessage(res.error));
        if (res.data.status !== "DRAFT") return router.push(`/purchases/${res.data.id}`);
        const values = toDraft(res.data, today);
        setSaved(res.data);
        setBaseline(values);
        setDraft(values);
        setErrors({});
        setBlocked(null);
      } catch {
        toast.error("Couldn't reload. Check your connection and try again.");
      }
    });
  }

  const text = (field: "billNo" | "billDate" | "dueDate" | "printedTotal", props: React.ComponentProps<"input">) => (
    <Input
      id={field}
      value={draft[field]}
      onChange={(e) => edit({ [field]: e.target.value }, field)}
      aria-invalid={Boolean(shown[field]) || undefined}
      aria-describedby={shown[field] ? `${field}-error` : undefined}
      className={CONTROL}
      {...props}
    />
  );

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      {saved && <RecordName name="Draft" />}
      <PageHeader
        title={bill ? "Edit draft" : "New bill"}
        caption={bill ? `${saved!.supplier.name} · Bill ${saved!.billNo}` : undefined}
        action={
          bill ? (
            <Button type="button" variant="outline" onClick={() => setDiscarding(true)}>
              Discard draft
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <FormSection title="Supplier and bill">
            <FormField
              label="Supplier"
              required
              id="supplierId"
              wide
              error={shown.supplierId}
              hint={draft.supplier ? (draft.supplier.gstin ? `GSTIN ${draft.supplier.gstin} · ${supplierState}` : "No GSTIN on file") : undefined}
            >
              <SearchCombobox<SupplierOption>
                id="supplierId"
                value={draft.supplier}
                onChange={(supplier) => edit({ supplier, ...NO_BILL_GST }, "supplierId", "billNo", "billCgst", "billSgst", "billIgst")}
                search={searchSuppliers}
                empty={(q) =>
                  q ? (
                    "No suppliers match."
                  ) : (
                    <span>
                      No suppliers yet.{" "}
                      <Link href="/contacts/new?type=SUPPLIER" target="_blank" className="text-primary underline-offset-4 hover:underline">
                        Add a supplier
                      </Link>
                    </span>
                  )
                }
                placeholder="Search suppliers"
                aria-invalid={Boolean(shown.supplierId) || undefined}
                autoFocus={!bill}
                className={`${CONTROL} w-full`}
              />
            </FormField>
            <FormField label="Bill no." required id="billNo" hint="The supplier's own number, as printed." error={shown.billNo}>
              {text("billNo", { maxLength: 40, autoComplete: "off" })}
            </FormField>
            <FormField label="Bill date" required id="billDate" error={shown.billDate}>
              {text("billDate", { type: "date" })}
            </FormField>
            <FormField label="Due date" optional id="dueDate" error={shown.dueDate}>
              {text("dueDate", { type: "date" })}
            </FormField>
            <FormField label="Supply type" id="supplyType" hint={supplyHint} error={shown.supplyType}>
              <Select value={supplyType} onValueChange={(v) => v && edit({ supplyType: v as Draft["supplyType"], ...NO_BILL_GST }, "supplyType", "billCgst", "billSgst", "billIgst")} disabled={!draft.supplier || known !== false}>
                <SelectTrigger id="supplyType" className="w-full data-[size=default]:h-11 sm:data-[size=default]:h-9" size="default">
                  <SelectValue>{(v: string) => SUPPLY_LABELS[v]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(SUPPLY_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Note" optional id="note" error={shown.note} wide>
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
            claimsInputTax={preview?.claimsInputTax ?? saved?.claimsInputTax ?? false}
          />
          <OldRates lines={draft.lines} date={draft.billDate} />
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
              {!company.complete && (
                <Alert>
                  <AlertDescription>
                    <GstMissing canEdit={company.canEdit} />
                  </AlertDescription>
                </Alert>
              )}
              {result?.failed && !calculating ? (
                <div className="text-sm">
                  <p className="text-muted-foreground">Couldn&apos;t work out the totals.</p>
                  <Button type="button" variant="ghost" size="sm" onClick={retry}>
                    Try again
                  </Button>
                </div>
              ) : (
                <div className={calculating ? "opacity-50" : undefined} aria-live="polite">
                  <TotalsRows
                    totals={totals} supplyType={supplyType} registration={preview?.registration ?? null} claimsInputTax={preview?.claimsInputTax ?? false}
                    gstBoxes={{ values: draft, errors: shown, onChange: (field, value) => edit({ [field]: value }, field) }}
                  />
                </div>
              )}
              {!priced.length && <p className="text-xs text-muted-foreground">Totals appear once a line has an item, quantity and rate.</p>}
              <FormField label="Total on the bill" optional id="printedTotal" hint="Moppo records a difference of up to ₹1 as round-off." error={shown.printedTotal}>
                {text("printedTotal", { inputMode: "decimal", autoComplete: "off" })}
              </FormField>
            </CardContent>
          </Card>
        </div>
      </div>

      {blocked && (
        <Alert role="alert">
          <AlertTitle>{blocked === "stale" ? "This draft changed" : "This bill is no longer a draft."}</AlertTitle>
          <AlertDescription>
            {blocked === "stale" && "Someone else saved changes to this bill while you were editing. Reload to see them. Your edits here will be lost."}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={pending}
              onClick={blocked === "stale" ? reload : () => router.push(`/purchases/${saved!.id}`)}
            >
              {blocked === "stale" ? "Reload draft" : "Open bill"}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => (dirty ? setLeaving(true) : router.push(listUrl("/purchases")))}>
          Cancel
        </Button>
        <Button type="submit" variant="outline" disabled={pending || blocked !== null}>
          {pending ? "Saving…" : "Save draft"}
        </Button>
        <Button type="button" disabled={pending || blocked !== null || !company.complete} onClick={() => save(true)}>
          Receive
        </Button>
      </div>

      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Leave without saving?"
        description="Your changes to this bill will be lost."
        cancelLabel="Keep editing"
        confirmLabel="Leave"
        onConfirm={() => router.push(listUrl("/purchases"))}
      />
      {saved && <DiscardDialog id={saved.id} version={saved.version} open={discarding} onOpenChange={setDiscarding} onDiscarded={() => router.push(listUrl("/purchases"))} />}
      {receiving && (
        <ReceiveDialog
          target={
            saved
              ? { id: saved.id, version: saved.version }
              : { draft: toInput(), lines: sentLines().map((l, i) => ({ lineNo: i + 1, itemName: l.item?.name ?? "", quantity: l.quantity, unitName: l.item?.unit ?? "" })) }
          }
          supplierName={draft.supplier?.name ?? "this supplier"}
          canEditCompany={company.canEdit}
          onClose={(refused?: Refusal) => {
            setReceiving(false);
            // The form then offers the same way out as a refused save.
            if (refused?.code === "STALE") setBlocked("stale");
            else if (refused?.code === "WRONG_STATUS") setBlocked("closed");
            else if (refused && !saved) showRefused(refused);
          }}
        />
      )}
    </form>
  );
}
