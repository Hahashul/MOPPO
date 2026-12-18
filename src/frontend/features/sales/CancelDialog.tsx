"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { cancelInvoiceAction, getSaleAction } from "@/backend/modules/sales/actions";
import type { CancelResult } from "@/backend/modules/sales/schema";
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

type Preview = { version: number; stock: CancelResult["stock"] };

/** Asks for the reason, shows what cancelling puts back in stock (a dry run), then cancels. Mount it to open it. */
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
        const sale = await getSaleAction(id);
        if (!sale.ok) return !stale && setError(failMessage(sale.error));
        current = sale.data.version;
      }
      const res = await cancelInvoiceAction({ id, version: current, dryRun: true });
      if (stale) return;
      if (res.ok) setPreview({ version: current, stock: res.data.stock });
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
        const res = await cancelInvoiceAction({ id, version: preview.version, reason });
        if (!res.ok) {
          sending.current = false;
          return setError(failMessage(res.error));
        }
        toast.success(`Invoice ${number} cancelled.`);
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
      title={`Cancel invoice ${number}?`}
      description="This puts the stock from this invoice back. The invoice keeps its number, stays in the list as Cancelled and can't be edited."
      cancelLabel="Keep invoice"
      confirmLabel="Cancel invoice"
      pendingLabel="Cancelling…"
      pending={pending}
      confirmDisabled={!preview || reason.trim().length < 3}
      onConfirm={cancel}
      error={error}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="cancel-reason" hint="Shown on the invoice.">
        <Textarea id="cancel-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      {preview ? (
        <div className="max-h-60 min-w-0 overflow-y-auto">
          {preview.stock.length === 0 ? (
            <p className="text-sm text-muted-foreground">No stock changes.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Back in stock</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {preview.stock.map((l) => (
                  <TableRow key={l.itemId}>
                    <TableCell className="whitespace-normal">{l.itemName}</TableCell>
                    <TableCell className="whitespace-normal">
                      +{l.quantity} {l.unit}
                      {l.onHandAfter !== null && <span className="block text-xs text-muted-foreground">On hand then {l.onHandAfter}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      ) : (
        !error && <Skeleton className="h-16" aria-label="Loading" />
      )}
    </ConfirmDialog>
  );
}
