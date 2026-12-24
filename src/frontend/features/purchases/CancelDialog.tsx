"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { cancelPurchaseAction, getPurchaseAction } from "@/backend/modules/purchases/actions";
import type { CancelResult } from "@/backend/modules/purchases/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { failMessage, NOT_SAVED } from "./lookups";

type Props = {
  id: string;
  number: string;
  /** The version on screen; a list row doesn't carry one, so it is read on open. */
  version?: number;
  onClose: () => void;
};

type Preview = { version: number; lines: CancelResult["lines"]; warning: string | null };

/** Asks for the reason, shows what cancelling takes out of stock (a dry run), then cancels. Mount it to open it. */
export function CancelDialog({ id, number, version, onClose }: Props) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  useEffect(() => {
    let stale = false;
    (async () => {
      let current = version;
      if (current === undefined) {
        const bill = await getPurchaseAction(id);
        if (!bill.ok) return !stale && setError(failMessage(bill.error));
        current = bill.data.version;
      }
      const res = await cancelPurchaseAction({ id, version: current, dryRun: true });
      if (stale) return;
      if (res.ok) setPreview({ version: current, lines: res.data.lines, warning: res.data.warning });
      else setError(failMessage(res.error));
    })().catch(() => !stale && setError(NOT_SAVED));
    return () => {
      stale = true;
    };
  }, [id, version]);

  function cancel() {
    if (sending.current || !preview) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await cancelPurchaseAction({ id, version: preview.version, reason });
        if (!res.ok) {
          sending.current = false;
          // Stock used since the dialog opened: the same refusal, and the button stays off.
          if (res.error.code === "INSUFFICIENT_STOCK") setPreview(null);
          return setError(failMessage(res.error));
        }
        toast.success(`Bill ${number} cancelled.`);
        onClose();
        router.refresh();
      } catch {
        sending.current = false;
        setError(NOT_SAVED);
      }
    });
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={`Cancel bill ${number}?`}
      description="This takes the stock from this bill back out. The bill stays in the list as Cancelled and can't be edited."
      cancelLabel="Keep bill"
      confirmLabel="Cancel bill"
      pendingLabel="Cancelling…"
      pending={pending}
      confirmDisabled={!preview || reason.trim().length < 3}
      onConfirm={cancel}
      error={error}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="cancel-reason" hint="Shown on the bill.">
        <Textarea id="cancel-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      {preview?.warning && (
        <Alert role="alert">
          <AlertDescription>{preview.warning}</AlertDescription>
        </Alert>
      )}
      {preview ? (
        <div className="max-h-60 min-w-0 overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>On hand</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums">
              {preview.lines.map((l) => (
                <TableRow key={l.lineNo}>
                  <TableCell className="whitespace-normal">{l.itemName}</TableCell>
                  <TableCell className="whitespace-normal">
                    {l.tracksStock ? `${l.onHandBefore} → ${l.onHandAfter} ${l.unit}` : "No stock change"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        !error && <Skeleton className="h-16" aria-label="Loading" />
      )}
    </ConfirmDialog>
  );
}
