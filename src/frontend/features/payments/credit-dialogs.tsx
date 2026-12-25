"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { applyCreditAction, listOpenDocumentsAction, recordRefundAction, recordSetOffAction, removeCreditAction } from "@/backend/modules/payments/actions";
import type { Credit, Direction, OpenDocument, PaymentPreview } from "@/backend/modules/payments/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { formatMoney } from "@/frontend/features/items/format";
import { indiaToday } from "@/frontend/features/stock/format";
import { DIRECTION, MODE_LABELS, type ModeKey } from "./labels";
import { failMessage } from "./lookups";
import { Changes, useChange } from "./payment-dialogs";
import { allocationsOf, SettleLines } from "./SettleLines";
import { useDryRun } from "./use-dry-run";
import { AccountField, useAccountPick } from "@/frontend/features/money/account-field";

/** The open invoices or bills of one contact; null while they load. */
function useOpenDocuments(direction: Direction, contactId: string) {
  const [docs, setDocs] = useState<OpenDocument[] | null>(null);
  useEffect(() => {
    let stale = false;
    listOpenDocumentsAction({ direction, contactId })
      .then((res) => !stale && setDocs(res.ok ? res.data.documents : []))
      .catch(() => !stale && setDocs([]));
    return () => {
      stale = true;
    };
  }, [direction, contactId]);
  return docs;
}

const afterOf = (changes: PaymentPreview["changes"] | undefined) => Object.fromEntries((changes ?? []).map((c) => [c.documentId, c.dueAfter]));

function OpenLines({ docs, direction, values, after, onChange }: { docs: OpenDocument[] | null; direction: Direction; values: Record<string, string>; after: Record<string, string>; onChange: (values: Record<string, string>) => void }) {
  if (docs === null) return <Skeleton className="h-16" aria-label="Loading" />;
  if (docs.length === 0) return <p className="text-sm text-muted-foreground">No open {DIRECTION[direction].docs}.</p>;
  return <SettleLines docs={docs} values={values} after={after} onChange={(id, v) => onChange({ ...values, [id]: v })} />;
}

/** Puts a note's unused credit on open invoices or bills. Mount it to open it. */
export function UseCreditDialog({ noteId, number, side, contactId, onClose }: { noteId: string; number: string; side: Direction; contactId: string; onClose: () => void }) {
  const d = DIRECTION[side];
  const [settle, setSettle] = useState<Record<string, string>>({});
  const docs = useOpenDocuments(side, contactId);
  const { error, pending, run } = useChange(onClose, "Credit used.");
  const allocations = allocationsOf(settle);
  const { result, checking } = useDryRun(allocations.length ? JSON.stringify(allocations) : null, async () => {
    const res = await applyCreditAction({ noteId, allocations, dryRun: true });
    return res.ok ? { ok: true as const, data: { preview: res.data } } : res;
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={`Use credit ${number}`}
      description={`Put it on open ${d.docs}. Leave a box empty to skip that one.`}
      cancelLabel="Close"
      confirmLabel="Save"
      pendingLabel="Saving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!result?.ok || checking}
      onConfirm={() => run(() => applyCreditAction({ noteId, allocations }))}
      error={error ?? (result && !result.ok ? failMessage(result.error) : null)}
      className="sm:max-w-[560px]"
    >
      <div className="max-h-72 min-w-0 overflow-y-auto">
        <OpenLines docs={docs} direction={side} values={settle} after={afterOf(result?.ok ? result.preview.changes : undefined)} onChange={setSettle} />
      </div>
    </ConfirmDialog>
  );
}

/** Gives one unused credit back in money: out to a customer, or in from a supplier. */
export function RefundDialog({ credit, side, onClose }: { credit: Credit; side: Direction; onClose: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(credit.unused);
  const [mode, setMode] = useState<ModeKey>("CASH");
  const account = useAccountPick(mode);
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(indiaToday);
  const { error, setError, pending, run } = useChange(onClose, "Refund recorded.");
  const input = {
    requestId,
    ...(credit.noteId ? { noteId: credit.noteId } : { paymentId: credit.paymentId! }),
    amount: amount.trim(),
    mode,
    accountId: account.accountId,
    reference: reference.trim(),
    paidOn,
  };
  const { result, checking } = useDryRun(input.amount && paidOn ? JSON.stringify(input) : null, () => recordRefundAction({ ...input, dryRun: true }));
  const set = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setError(null);
  };
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={`Refund ${credit.number}`}
      description={`${side === "RECEIVED" ? "Money you pay back to the customer" : "Money the supplier pays back to you"}. Up to ${formatMoney(credit.unused)}.`}
      cancelLabel="Close"
      confirmLabel="Save refund"
      pendingLabel="Saving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!result?.ok || checking}
      onConfirm={() => run(() => recordRefundAction(input))}
      error={error ?? (result && !result.ok ? failMessage(result.error) : null)}
      className="sm:max-w-[480px]"
    >
      <div className="space-y-3">
        <FormField label="Amount (₹)" required id="refund-amount">
          <Input id="refund-amount" inputMode="decimal" value={amount} onChange={(e) => set(setAmount)(e.target.value)} />
        </FormField>
        <FormField label="How was it paid" required id="refund-mode">
          <Select value={mode} onValueChange={(v) => set(setMode)(v as ModeKey)}>
            <SelectTrigger id="refund-mode" className="w-full">
              <SelectValue>{(v: ModeKey) => MODE_LABELS[v]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(MODE_LABELS) as ModeKey[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {MODE_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <AccountField id="refund-account" label={side === "RECEIVED" ? "Paid from" : "Received in"} account={account} />
        <FormField label="Date" required id="refund-date">
          <DateBox label="Date" id="refund-date" value={paidOn} max={indiaToday()} onChange={(v) => set(setPaidOn)(v)} />
        </FormField>
        <FormField label="Reference" optional id="refund-reference">
          <Input id="refund-reference" maxLength={60} value={reference} onChange={(e) => set(setReference)(e.target.value)} />
        </FormField>
      </div>
    </ConfirmDialog>
  );
}

/** Clears equal amounts of what the contact owes us and what we owe them. No money moves. */
export function SetOffDialog({ contactId, onClose }: { contactId: string; onClose: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(indiaToday);
  const [invoices, setInvoices] = useState<Record<string, string>>({});
  const [bills, setBills] = useState<Record<string, string>>({});
  const owedToUs = useOpenDocuments("RECEIVED", contactId);
  const weOwe = useOpenDocuments("PAID", contactId);
  const { error, setError, pending, run } = useChange(onClose, "Set off.");
  const input = { requestId, contactId, amount: amount.trim(), paidOn, receivables: allocationsOf(invoices), payables: allocationsOf(bills) };
  const ready = input.amount && paidOn && input.receivables.length && input.payables.length;
  const { result, checking } = useDryRun(ready ? JSON.stringify(input) : null, async () => {
    const res = await recordSetOffAction({ ...input, dryRun: true });
    return res.ok ? { ok: true as const, data: { preview: res.data } } : res;
  });
  const set = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setError(null);
  };
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title="Set off"
      description="Take the same amount off what they owe you and what you owe them. No money moves."
      cancelLabel="Close"
      confirmLabel="Save set-off"
      pendingLabel="Saving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!result?.ok || checking}
      onConfirm={() => run(() => recordSetOffAction(input))}
      error={error ?? (result && !result.ok ? failMessage(result.error) : null)}
      className="sm:max-w-[560px]"
    >
      <div className="max-h-[50vh] min-w-0 space-y-4 overflow-y-auto">
        <div className="grid grid-cols-2 gap-3 px-1">
          <FormField label="Amount (₹)" required id="setoff-amount">
            <Input id="setoff-amount" inputMode="decimal" value={amount} onChange={(e) => set(setAmount)(e.target.value)} />
          </FormField>
          <FormField label="Date" required id="setoff-date">
            <DateBox label="Date" id="setoff-date" value={paidOn} max={indiaToday()} onChange={(v) => set(setPaidOn)(v)} />
          </FormField>
        </div>
        <section className="space-y-2">
          <h3 className="text-label text-muted-foreground">Invoices they owe you</h3>
          <OpenLines docs={owedToUs} direction="RECEIVED" values={invoices} after={afterOf(result?.ok ? result.preview.receivableChanges : undefined)} onChange={set(setInvoices)} />
        </section>
        <section className="space-y-2">
          <h3 className="text-label text-muted-foreground">Bills you owe them</h3>
          <OpenLines docs={weOwe} direction="PAID" values={bills} after={afterOf(result?.ok ? result.preview.payableChanges : undefined)} onChange={set(setBills)} />
        </section>
      </div>
    </ConfirmDialog>
  );
}

/** Takes a note's credit off an invoice or bill it was put on: shows the due before and after. */
export function TakeOffCredit({ noteId, allocationId, number, side }: { noteId: string; allocationId: string; number: string; side: Direction }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`Take credit off ${number}`}>
        Take off
      </Button>
      {open && <TakeOffDialog noteId={noteId} allocationId={allocationId} number={number} side={side} onClose={() => setOpen(false)} />}
    </>
  );
}

function TakeOffDialog({ noteId, allocationId, number, side, onClose }: { noteId: string; allocationId: string; number: string; side: Direction; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const { error, pending, run } = useChange(() => {
    onClose();
    router.refresh();
  }, `Credit taken off ${number}.`);
  const { result } = useDryRun("open", async () => {
    const res = await removeCreditAction({ noteId, allocationId, dryRun: true });
    return res.ok ? { ok: true as const, data: { preview: res.data } } : res;
  });
  const shown = error ?? (result && !result.ok ? failMessage(result.error) : null);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={`Take the credit off ${number}?`}
      description="It owes that money again, and the credit can be used again."
      cancelLabel="Keep it"
      confirmLabel="Take off"
      pendingLabel="Removing…"
      pending={pending}
      confirmDisabled={!result?.ok || reason.trim().length < 3}
      onConfirm={() => run(() => removeCreditAction({ noteId, allocationId, reason }))}
      error={shown}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="take-off-reason" hint="Kept in the history.">
        <Textarea id="take-off-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      {result?.ok ? <Changes preview={{ allocated: "0", onAccount: "0", changes: result.preview.changes }} docWord={DIRECTION[side].doc} /> : !shown && <Skeleton className="h-16" aria-label="Loading" />}
    </ConfirmDialog>
  );
}
