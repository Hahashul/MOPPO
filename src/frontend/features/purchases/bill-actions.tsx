"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { copyPurchaseAction, discardDraftAction, getPurchaseAction } from "@/backend/modules/purchases/actions";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { failMessage, NOT_SAVED } from "./lookups";

/** "Copy to new draft": one requestId per intended copy, so a retry never makes two. */
export function useCopyBill() {
  const router = useRouter();
  const [copying, startTransition] = useTransition();
  const requestId = useRef<string | null>(null);

  function copy(id: string) {
    startTransition(async () => {
      requestId.current ??= crypto.randomUUID();
      try {
        const res = await copyPurchaseAction({ id, requestId: requestId.current });
        if (!res.ok) return void toast.error(failMessage(res.error));
        requestId.current = null;
        toast.success("Copied into a new draft. Check the details before receiving.");
        router.push(`/purchases/${res.data.purchase.id}/edit`);
      } catch {
        toast.error(NOT_SAVED);
      }
    });
  }

  return { copy, copying };
}

type DiscardProps = {
  id: string;
  /** The version on screen; a list row doesn't carry one, so it is read on confirm. */
  version?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscarded: () => void;
};

export function DiscardDialog({ id, version, open, onOpenChange, onDiscarded }: DiscardProps) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function discard() {
    setError(null);
    startTransition(async () => {
      try {
        let current = version;
        if (current === undefined) {
          const bill = await getPurchaseAction(id);
          if (!bill.ok) return setError(failMessage(bill.error));
          current = bill.data.version;
        }
        const res = await discardDraftAction({ id, version: current });
        if (!res.ok) return setError(failMessage(res.error));
        onOpenChange(false);
        toast.success("Draft discarded.");
        onDiscarded();
      } catch {
        setError(NOT_SAVED);
      }
    });
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => {
        setError(null);
        onOpenChange(o);
      }}
      title="Discard this draft?"
      description="It stays in the list as Cancelled. It never got a number and changed no stock."
      cancelLabel="Keep draft"
      confirmLabel="Discard draft"
      pendingLabel="Discarding…"
      pending={pending}
      error={error}
      onConfirm={discard}
    />
  );
}
