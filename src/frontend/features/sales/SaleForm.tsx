"use client";

import { listUrl } from "@/frontend/components/moppo/last-list";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { GST_STATES } from "@/backend/lib/gstin";
import { amendInvoiceAction, getSaleAction, previewAmendAction, saveSaleDraftAction, walkInCustomerAction } from "@/backend/modules/sales/actions";
import type { AmendPreview, CustomerOption, SaleView, SalePreview } from "@/backend/modules/sales/schema";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/frontend/components/ui/combobox";
import { Input } from "@/frontend/components/ui/input";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { FormSection } from "@/frontend/components/moppo/form-layout";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { Switch } from "@/frontend/components/ui/switch";
import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { formatMoney } from "@/frontend/features/items/format";
import { fieldErrors, isBlank, isComplete, lineInput, toDraft, type Draft } from "./draft";
import { OldRates } from "./OldRates";
import { LineEditor } from "./LineEditor";
import { failMessage, NOT_SAVED, searchCustomers } from "./lookups";
import { DeliveryFields } from "./DeliveryFields";
import { ProfileMissing, TotalsRows } from "./Totals";
import { usePreview } from "./use-preview";

type Props = {
  /** The draft or issued invoice being edited; null for a new invoice. */
  sale: SaleView | null;
  today: string;
  company: { complete: boolean; canEdit: boolean };
};

// A-Z for the person choosing; GST_STATES itself is keyed by code.
const STATES = Object.entries(GST_STATES)
  .map(([code, name]) => ({ id: code, name }))
  .sort((a, b) => a.name.localeCompare(b.name));
type State = (typeof STATES)[number];

/** First day of the financial year (April 1) that `today` falls in; staff cannot date an invoice before it. */
const financialYearStart = (today: string) => {
  const [y, m] = today.split("-").map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
};

const CONTROL = "h-11 sm:h-9";
// Where focus goes for a refused field, in page order.
const FIELD_IDS = ["contactId", "invoiceDate", "dueDate", "buyerStateCode", "deliveryAddress.line1", "deliveryAddress.city", "deliveryAddress.state", "deliveryAddress.pincode", "note", "reason"];

type PreviewInput = {
  id?: string;
  version?: number;
  contactId: string;
  invoiceDate: string;
  dueDate: string;
  buyerStateCode?: string;
  note: string;
  deliveryAddress: Draft["delivery"];
  lines: ReturnType<typeof lineInput>[];
};
/** What the totals card and the lines show, whichever question was asked. */
type Shown = Pick<SalePreview, "supplyType" | "supplyTypeKnown" | "lines" | "totals" | "warnings"> & { amend: AmendPreview | null };

async function askDraft(i: PreviewInput) {
  const res = await saveSaleDraftAction({ contactId: i.contactId, invoiceDate: i.invoiceDate, dueDate: i.dueDate, buyerStateCode: i.buyerStateCode, note: i.note, deliveryAddress: i.deliveryAddress, lines: i.lines, dryRun: true });
  if (!res.ok) return res;
  return { ok: true as const, data: { ...res.data.preview!, amend: null } satisfies Shown };
}

async function askAmend(i: PreviewInput) {
  const res = await previewAmendAction({ id: i.id!, version: i.version!, contactId: i.contactId, dueDate: i.dueDate, buyerStateCode: i.buyerStateCode, note: i.note, deliveryAddress: i.deliveryAddress, lines: i.lines });
  if (!res.ok) return res;
  const d = res.data;
  return { ok: true as const, data: { supplyType: d.supplyTypeAfter, supplyTypeKnown: true, lines: d.lines, totals: d.totalsAfter, warnings: d.warnings, amend: d } satisfies Shown };
}

const SUPPLY_WORDS = { INTRA: "CGST + SGST", INTER: "IGST", NONE: "no GST" };

function Changes({ amend }: { amend: AmendPreview | null }) {
  if (!amend) return <p className="text-sm text-muted-foreground">Change the buyer or the items to see what it does.</p>;
  if (amend.noChange) return <p className="text-sm text-muted-foreground">Nothing has changed yet.</p>;
  return (
    <div className="space-y-3 text-sm tabular-nums">
      {amend.creditLimit && (
        <p className="text-destructive">
          {formatMoney(amend.creditLimit.over)} over the credit limit of {formatMoney(amend.creditLimit.limit)}.
        </p>
      )}
      <p>
        Total {formatMoney(amend.totalsBefore.total)} → <strong>{formatMoney(amend.totalsAfter.total)}</strong>
      </p>
      {amend.supplyTypeBefore !== amend.supplyTypeAfter && (
        <p>
          Tax changes from {SUPPLY_WORDS[amend.supplyTypeBefore]} to {SUPPLY_WORDS[amend.supplyTypeAfter]}.
        </p>
      )}
      {amend.stock.length > 0 ? (
        <ul className="space-y-2">
          {amend.stock.map((s) => {
            const back = s.needed.startsWith("-");
            const short = s.shortBy !== "0";
            return (
              <li key={s.itemId}>
                <span className="block">
                  {s.itemName}: {back ? `${s.needed.slice(1)} ${s.unit} back in stock` : `${s.needed} ${s.unit} more out of stock`}
                </span>
                <span className="block text-xs text-muted-foreground">
                  On hand {s.onHand} → {s.onHandAfter} {s.unit}
                </span>
                {short && (
                  <span role="alert" className="block text-xs text-destructive">
                    Short by {s.shortBy} {s.unit}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">Stock does not change.</p>
      )}
    </div>
  );
}

/** What will print under the customer's name. */
function PrintedAddress({ customer }: { customer: CustomerOption }) {
  const a = customer.address;
  // A state on its own is not an address.
  const text = a && (a.line1 || a.city || a.pincode) && [a.line1, [a.city, a.pincode].filter(Boolean).join(" "), a.state].filter(Boolean).join(", ");
  return (
    <p className="mt-2 text-sm text-muted-foreground">
      {text || (
        <>
          No address saved.{" "}
          <Link href={`/contacts/${customer.id}/edit`} target="_blank" className="text-primary underline-offset-4 hover:underline">
            Edit contact
          </Link>
        </>
      )}
    </p>
  );
}

export function SaleForm({ sale, today, company }: Props) {
  const router = useRouter();
  const amending = sale?.status === "ISSUED";
  const [baseline, setBaseline] = useState(() => toDraft(sale, today));
  const [draft, setDraft] = useState(baseline);
  const [saved, setSaved] = useState(sale);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Why saving is blocked until a reload (STALE) or for good (no longer editable). */
  const [blocked, setBlocked] = useState<"stale" | "closed" | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** The credit-limit refusal an owner or admin may continue past. */
  const [overLimit, setOverLimit] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  useLeaveGuard(pending);
  // One per intended new invoice, kept across retries so it is never saved twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const self = saved ? { id: saved.id, version: saved.version } : { requestId };
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const priced = draft.lines.filter(isComplete);
  const customer = draft.customer;
  const { result, calculating, retry } = usePreview<PreviewInput, Shown>(
    amending ? askAmend : askDraft,
    customer && priced.length
      ? {
          ...(saved ? { id: saved.id, version: saved.version } : {}),
          contactId: customer.id,
          invoiceDate: draft.invoiceDate,
          dueDate: draft.dueDate,
          buyerStateCode: draft.buyerStateCode || undefined,
          note: draft.note,
          deliveryAddress: draft.delivery,
          lines: priced.map(lineInput),
        }
      : null,
    priced.map((l) => l.key)
  );
  const preview = result?.preview ?? null;
  const previewErrors = result?.error && !calculating ? fieldErrors(result.error, result.sentKeys) : {};
  const shown = { ...previewErrors, ...errors };
  const totals = priced.length && preview?.lines.length ? preview.totals : null;
  const amounts = Object.fromEntries((preview?.lines ?? []).map((l, i) => [result!.sentKeys[i], l.lineTotal]));
  const supplyType = preview?.supplyType ?? saved?.supplyType ?? "INTRA";
  const amend = preview?.amend ?? null;
  const shortages = amend?.shortages.length ?? 0;

  const stateName = draft.buyerStateCode ? GST_STATES[draft.buyerStateCode as keyof typeof GST_STATES] : undefined;
  const fromGstin = Boolean(customer?.gstin);

  function edit(patch: Partial<Draft>, ...cleared: string[]) {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !cleared.some((c) => key === c || key.startsWith(`${c}.`)))));
  }

  function pickCustomer(c: CustomerOption | null) {
    // The delivery address belongs to the customer it was typed for.
    edit({ customer: c, buyerStateCode: c?.stateCode ?? "", delivery: null }, "contactId", "buyerStateCode", "deliveryAddress");
  }

  const [walkInBusy, setWalkInBusy] = useState(false);
  async function pickWalkIn() {
    setWalkInBusy(true);
    try {
      const res = await walkInCustomerAction();
      if (res.ok) pickCustomer(res.data);
      else setErrors((e) => ({ ...e, contactId: failMessage(res.error) }));
    } catch {
      setErrors((e) => ({ ...e, contactId: NOT_SAVED }));
    } finally {
      setWalkInBusy(false);
    }
  }

  function save(accepted = false) {
    if (sending.current || blocked) return;
    sending.current = true;
    const lines = draft.lines.filter((l) => !isBlank(l));
    startTransition(async () => {
      try {
        const common = {
          contactId: draft.customer?.id ?? "",
          dueDate: draft.dueDate,
          buyerStateCode: draft.buyerStateCode || undefined,
          note: draft.note,
          deliveryAddress: draft.delivery,
          lines: lines.map(lineInput),
        };
        const res = amending
          ? await amendInvoiceAction({ id: saved!.id, version: saved!.version, reason: draft.reason, overLimit: accepted, ...common })
          : await saveSaleDraftAction({ ...self, invoiceDate: draft.invoiceDate, ...common });
        if (!res.ok) {
          const { code } = res.error;
          if (code === "KEY_REUSED") setRequestId(crypto.randomUUID());
          if (code === "STALE") return setBlocked("stale");
          if (code === "NOT_DRAFT" || code === "NOT_ISSUED" || code === "SALE_CANCELLED") return setBlocked("closed");
          if (code === "CREDIT_LIMIT" && res.error.details?.canOverride === "yes") return setOverLimit(res.error.message);
          const found = fieldErrors(res.error, lines.map((l) => l.key));
          toast.error(failMessage(res.error), { id: "sale-form" });
          if (code === "RETRY" || Object.keys(found).length === 0) return;
          setErrors(found);
          const first = FIELD_IDS.find((f) => found[f]);
          if (first) document.getElementById(first)?.focus();
          return;
        }
        const next = res.data.sale!;
        setBaseline(draft);
        setErrors({});
        if (amending) toast.success(`Invoice ${next.number} amended. The number is unchanged.`, { id: "sale-form" });
        else toast.success("Draft saved.", { id: "sale-form" });
        router.push(`/sales/${next.id}`);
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
        const res = await getSaleAction(saved!.id);
        if (!res.ok) return void toast.error(failMessage(res.error));
        if (res.data.status === "CANCELLED") return router.push(`/sales/${res.data.id}`);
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

  const back = saved ? `/sales/${saved.id}` : "/sales";

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <RecordName name={saved?.number ?? "Draft"} />
      <PageHeader
        title={amending ? `Edit invoice ${saved!.number}` : saved ? "Edit draft" : "New invoice"}
        caption={amending ? "The number and date stay the same. Say why you are changing it." : undefined}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <FormSection title="Customer and invoice">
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
                onChange={pickCustomer}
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
                autoFocus={!sale}
                disabled={amending && !company.canEdit}
                className={`${CONTROL} w-full`}
              />
              {amending && !company.canEdit && <p className="mt-2 text-sm text-muted-foreground">Only an owner or admin can change the customer of an issued invoice.</p>}
              {customer && <PrintedAddress customer={customer} />}
              {!amending && (
                <Button type="button" variant="outline" className="mt-2 h-11 w-full sm:h-9 sm:w-auto" onClick={pickWalkIn} disabled={walkInBusy}>
                  {walkInBusy ? "Finding…" : "Walk-in customer"}
                </Button>
              )}
            </FormField>
            <FormField label="Invoice date" required id="invoiceDate" error={shown.invoiceDate} hint={amending ? "The date can't change." : company.canEdit ? undefined : "Today or an earlier date this financial year."}>
              <Input
                id="invoiceDate"
                type="date"
                value={draft.invoiceDate}
                disabled={amending}
                min={company.canEdit ? undefined : financialYearStart(today)}
                max={company.canEdit ? undefined : today}
                onChange={(e) => edit({ invoiceDate: e.target.value }, "invoiceDate")}
                aria-invalid={Boolean(shown.invoiceDate) || undefined}
                className={CONTROL}
              />
            </FormField>
            <FormField label="Due date" optional id="dueDate" error={shown.dueDate} hint="Blank: due 30 days after the invoice date.">
              <Input
                id="dueDate"
                type="date"
                value={draft.dueDate}
                min={draft.invoiceDate}
                onChange={(e) => edit({ dueDate: e.target.value }, "dueDate")}
                aria-invalid={Boolean(shown.dueDate) || undefined}
                className={CONTROL}
              />
            </FormField>
            <FormField
              label="Customer's state"
              required
              id="buyerStateCode"
              error={shown.buyerStateCode}
              hint={
                !customer
                  ? "Choose a customer first."
                  : fromGstin
                    ? "Set from the customer's GSTIN."
                    : amending && !company.canEdit
                      ? "Only an owner or admin can change it on an issued invoice."
                      : "Decides CGST + SGST or IGST."
              }
            >
              <Combobox
                items={STATES}
                value={STATES.find((s) => s.id === draft.buyerStateCode) ?? null}
                onValueChange={(s: State | null) => edit({ buyerStateCode: s?.id ?? "" }, "buyerStateCode")}
                itemToStringLabel={(s: State) => s.name}
                isItemEqualToValue={(a: State, b: State) => a.id === b.id}
                disabled={!customer || fromGstin || (amending && !company.canEdit)}
              >
                <ComboboxInput
                  id="buyerStateCode"
                  disabled={!customer || fromGstin || (amending && !company.canEdit)}
                  placeholder={stateName ?? "Choose a state"}
                  aria-invalid={Boolean(shown.buyerStateCode) || undefined}
                  className={`${CONTROL} w-full`}
                />
                <ComboboxContent>
                  <ComboboxEmpty>No state matches.</ComboboxEmpty>
                  <ComboboxList>
                    {(s: State) => (
                      <ComboboxItem key={s.id} value={s}>
                        <span className="min-w-0 flex-1 truncate">{s.name}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">{s.id}</span>
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            </FormField>
            <div className="space-y-4 sm:col-span-2">
              <label className="flex w-fit items-center gap-2 text-sm font-medium">
                <Switch
                  checked={draft.delivery !== null}
                  onCheckedChange={(on) => edit({ delivery: on ? { line1: "", city: "", state: "", pincode: "" } : null }, "deliveryAddress")}
                />
                Deliver to another address
              </label>
              {draft.delivery && (
                <DeliveryFields value={draft.delivery} errors={shown} onChange={(delivery, field) => edit({ delivery }, `deliveryAddress.${field}`)} />
              )}
            </div>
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
            rateLocked={amending && !company.canEdit}
          />
          <OldRates lines={draft.lines} date={draft.invoiceDate} />
          {amending && !company.canEdit && (
            <p className="-mt-3 text-sm text-muted-foreground">Price and GST % follow the item list. Only an owner or admin can change them.</p>
          )}

          {amending && (
            <FormSection title="Why are you changing it?">
              <FormField label="Reason" required id="reason" wide error={shown.reason} hint="Shown in the invoice history. 3 to 200 characters.">
                <Textarea id="reason" rows={2} maxLength={200} value={draft.reason} onChange={(e) => edit({ reason: e.target.value }, "reason")} aria-invalid={Boolean(shown.reason) || undefined} />
              </FormField>
            </FormSection>
          )}
        </div>

        <div className="space-y-6">
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Totals
                {calculating && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Working out the totals" />}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!amending && !company.complete && (
                <Alert>
                  <AlertDescription>
                    <ProfileMissing canEdit={company.canEdit} />
                  </AlertDescription>
                </Alert>
              )}
              {preview?.warnings.map((w) => (
                <Alert key={w}>
                  <AlertDescription>{w}</AlertDescription>
                </Alert>
              ))}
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
          {amending && (
            <Card>
              <CardHeader>
                <CardTitle>Changes</CardTitle>
              </CardHeader>
              <CardContent aria-live="polite" className={calculating ? "opacity-50" : undefined}>
                <Changes amend={amend} />
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {blocked && (
        <Alert role="alert">
          <AlertTitle>{blocked === "stale" ? "This invoice changed" : amending ? "This invoice can't be edited any more." : "This invoice is no longer a draft."}</AlertTitle>
          <AlertDescription>
            {blocked === "stale" && "Someone else changed this invoice while you were editing. Reload to see the changes. Your edits here will be lost."}
            <Button type="button" variant="outline" size="sm" className="mt-3" disabled={pending} onClick={blocked === "stale" ? reload : () => router.push(listUrl(back))}>
              {blocked === "stale" ? "Reload invoice" : "Open invoice"}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => (dirty ? setLeaving(true) : router.push(listUrl(back)))}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || blocked !== null || (amending && (amend?.noChange === true || shortages > 0 || draft.reason.trim().length < 3))}>
          {pending ? "Saving…" : amending ? "Save changes" : "Save draft"}
        </Button>
      </div>

      <ConfirmDialog
        open={overLimit !== null}
        onOpenChange={(o) => !o && setOverLimit(null)}
        title="Over the credit limit"
        description={overLimit ?? undefined}
        cancelLabel="Keep editing"
        confirmLabel="Save anyway"
        destructive={false}
        onConfirm={() => {
          setOverLimit(null);
          save(true);
        }}
      />

      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Leave without saving?"
        description="Your changes to this invoice will be lost."
        cancelLabel="Keep editing"
        confirmLabel="Leave"
        onConfirm={() => router.push(listUrl(back))}
      />
    </form>
  );
}
