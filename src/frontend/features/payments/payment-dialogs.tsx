"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { allocatePaymentAction, cancelPaymentAction, changePaymentAccountAction, listOpenDocumentsAction, removeAllocationAction } from "@/backend/modules/payments/actions";
import type { OpenDocument, PaymentPreview, PaymentView } from "@/backend/modules/payments/schema";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { formatMoney } from "@/frontend/features/items/format";
import { DIRECTION } from "./labels";
import { failMessage, NOT_SAVED } from "./lookups";
import { allocationsOf, SettleLines } from "./SettleLines";
import { useDryRun } from "./use-dry-run";
import { AccountField, useAccountPick } from "@/frontend/features/money/account-field";

type P = Pick<PaymentView, "id" | "number" | "version" | "direction" | "contactId">;
type Ask = () => Promise<{ ok: true; data: unknown } | { ok: false; error: { code: string; message: string } }>;

/** What the change would do to each invoice or bill: due before and after, from the service. */
export function Changes({ preview, docWord }: { preview: PaymentPreview; docWord: string }) {
  if (preview.changes.length === 0) return <p className="text-sm text-muted-foreground">No {docWord} changes.</p>;
  return (
    <div className="max-h-60 min-w-0 overflow-y-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="capitalize">{docWord}</TableHead>
            <TableHead className="text-right">Due before</TableHead>
            <TableHead className="text-right">Due after</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="tabular-nums">
          {preview.changes.map((c) => (
            <TableRow key={c.documentId}>
              <TableCell className="whitespace-normal">{c.documentNumber ?? "—"}</TableCell>
              <TableCell className="text-right">{formatMoney(c.dueBefore)}</TableCell>
              <TableCell className="text-right">{formatMoney(c.dueAfter)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Runs a write after a dry run showed its effect; closes and refreshes on success. */
export function useChange(onClose: () => void, done: string) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  function run(write: Ask) {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await write();
        if (!res.ok) {
          sending.current = false;
          return setError(failMessage(res.error));
        }
        toast.success(done);
        // One transition: the dialog closes as the new status appears.
        startTransition(() => {
          router.refresh();
          onClose();
        });
      } catch {
        sending.current = false;
        setError(NOT_SAVED);
      }
    });
  }
  return { error, setError, pending, run };
}

/** Cancel a payment: the reason, and what happens to each invoice or bill it had settled. Mount it to open it. */
export function CancelPaymentDialog({ payment, onClose }: { payment: P & Pick<PaymentView, "isRefund" | "setOffWith">; onClose: () => void }) {
  const d = DIRECTION[payment.direction];
  const [reason, setReason] = useState("");
  const { error, pending, run } = useChange(onClose, `${payment.number} cancelled.`);
  const { result } = useDryRun("open", () => cancelPaymentAction({ id: payment.id, version: payment.version, dryRun: true }));
  const shown = error ?? (result && !result.ok ? failMessage(result.error) : null);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={`Cancel ${payment.isRefund ? "refund" : d.noun} ${payment.number}?`}
      description={
        payment.isRefund
          ? "It keeps its number and stays in the list as Cancelled. The credit it used can be used again."
          : payment.setOffWith
            ? `This is half of a set-off. ${payment.setOffWith.number} is cancelled with it, and the invoices and bills owe that money again.`
            : `It keeps its number and stays in the list as Cancelled. Any ${d.docs} it settled owe that money again.`
      }
      cancelLabel={`Keep ${payment.isRefund ? "refund" : d.noun}`}
      confirmLabel={`Cancel ${payment.isRefund ? "refund" : d.noun}`}
      pendingLabel="Cancelling…"
      pending={pending}
      confirmDisabled={!result?.ok || reason.trim().length < 3}
      onConfirm={() => run(() => cancelPaymentAction({ id: payment.id, version: payment.version, reason }))}
      error={shown}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="cancel-reason" hint="Shown on the payment.">
        <Textarea id="cancel-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      {result?.ok && result.preview ? !payment.isRefund && <Changes preview={result.preview} docWord={d.doc} /> : !shown && <Skeleton className="h-16" aria-label="Loading" />}
    </ConfirmDialog>
  );
}

/** Take one allocation off a payment: shows the document's due before and after. */
export function RemoveAllocationDialog({ payment, allocationId, documentNumber, onClose }: { payment: P; allocationId: string; documentNumber: string | null; onClose: () => void }) {
  const d = DIRECTION[payment.direction];
  const [reason, setReason] = useState("");
  const { error, pending, run } = useChange(onClose, `Taken off ${documentNumber ?? d.doc}.`);
  const { result } = useDryRun("open", () => removeAllocationAction({ id: payment.id, allocationId, version: payment.version, reason: "Preview", dryRun: true }));
  const shown = error ?? (result && !result.ok ? failMessage(result.error) : null);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={`Take ${payment.number} off ${documentNumber ?? `this ${d.doc}`}?`}
      description={`The ${d.doc} owes that money again, and it goes back on account for ${payment.number}.`}
      cancelLabel="Keep it"
      confirmLabel="Remove allocation"
      pendingLabel="Removing…"
      pending={pending}
      confirmDisabled={!result?.ok || reason.trim().length < 3}
      onConfirm={() => run(() => removeAllocationAction({ id: payment.id, allocationId, version: payment.version, reason }))}
      error={shown}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="remove-reason" hint="Kept in the history.">
        <Textarea id="remove-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      {result?.ok && result.preview ? <Changes preview={result.preview} docWord={d.doc} /> : !shown && <Skeleton className="h-16" aria-label="Loading" />}
    </ConfirmDialog>
  );
}

/** Moves a payment's money to another account. */
export function ChangeAccountDialog({ payment, onClose }: { payment: P & Pick<PaymentView, "mode" | "account">; onClose: () => void }) {
  const account = useAccountPick(payment.mode);
  const [chosen, setChosen] = useState(payment.account?.id ?? "");
  const { error, setError, pending, run } = useChange(onClose, "Account changed.");
  const pick = (id: string) => {
    setChosen(id);
    setError(null);
  };
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title="Change account"
      description="Only the account changes. The amount and invoices stay the same."
      cancelLabel="Close"
      confirmLabel="Save"
      pendingLabel="Saving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!chosen || chosen === payment.account?.id}
      onConfirm={() => run(() => changePaymentAccountAction({ id: payment.id, version: payment.version, accountId: chosen }))}
      error={error}
    >
      <AccountField id="change-account" label="Account" account={{ ...account, accountId: chosen, pick }} />
    </ConfirmDialog>
  );
}

/** Settle open invoices or bills with the money still on account. */
export function AllocateDialog({ payment, onClose }: { payment: P; onClose: () => void }) {
  const d = DIRECTION[payment.direction];
  const [docs, setDocs] = useState<OpenDocument[] | null>(null);
  const [settle, setSettle] = useState<Record<string, string>>({});
  const { error, pending, run } = useChange(onClose, "Saved.");
  useEffect(() => {
    let stale = false;
    listOpenDocumentsAction({ direction: payment.direction, contactId: payment.contactId })
      .then((res) => !stale && setDocs(res.ok ? res.data.documents : []))
      .catch(() => !stale && setDocs([]));
    return () => {
      stale = true;
    };
  }, [payment.direction, payment.contactId]);
  const allocations = allocationsOf(settle);
  const { result, checking } = useDryRun(allocations.length ? JSON.stringify(allocations) : null, () =>
    allocatePaymentAction({ id: payment.id, version: payment.version, allocations, dryRun: true })
  );
  const shown = error ?? (result && !result.ok ? failMessage(result.error) : null);
  const after = Object.fromEntries((result?.ok ? (result.preview?.changes ?? []) : []).map((c) => [c.documentId, c.dueAfter]));
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={`Settle ${d.docs} with ${payment.number}`}
      description="Use the money still on account. Leave a box empty to skip that one."
      cancelLabel="Close"
      confirmLabel="Save"
      pendingLabel="Saving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!result?.ok || checking}
      onConfirm={() => run(() => allocatePaymentAction({ id: payment.id, version: payment.version, allocations }))}
      error={shown}
      className="sm:max-w-[560px]"
    >
      <div className="max-h-72 min-w-0 overflow-y-auto">
        {docs === null ? (
          <Skeleton className="h-16" aria-label="Loading" />
        ) : docs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open {d.docs} for this {d.who.toLowerCase()}.</p>
        ) : (
          <SettleLines docs={docs} values={settle} after={after} onChange={(id, v) => setSettle({ ...settle, [id]: v })} />
        )}
      </div>
    </ConfirmDialog>
  );
}
