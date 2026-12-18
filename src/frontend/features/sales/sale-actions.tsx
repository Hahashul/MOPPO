"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { discardSaleDraftAction, getSaleAction, issueInvoiceAction } from "@/backend/modules/sales/actions";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { failMessage, NOT_SAVED } from "./lookups";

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
          const sale = await getSaleAction(id);
          if (!sale.ok) return setError(failMessage(sale.error));
          current = sale.data.version;
        }
        const res = await discardSaleDraftAction({ id, version: current });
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

type IssueProps = { id: string; version: number; open: boolean; onOpenChange: (open: boolean) => void };

/** Asks once, then issues: the invoice gets its number and the stock goes out. */
export function IssueDialog({ id, version, open, onOpenChange }: IssueProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  function issue() {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await issueInvoiceAction({ id, version });
        if (!res.ok) {
          setError(failMessage(res.error));
          // A shortage or a stale version: the page then shows the current state.
          if (res.error.code === "INSUFFICIENT_STOCK" || res.error.code === "STALE") router.refresh();
          return;
        }
        onOpenChange(false);
        toast.success(`Invoice ${res.data.sale.number} issued.`);
        router.refresh();
      } catch {
        setError(NOT_SAVED);
      } finally {
        sending.current = false;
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
      title="Issue this invoice?"
      description="It gets its number and the stock goes out. After this, changes need a reason."
      cancelLabel="Not yet"
      confirmLabel="Issue invoice"
      pendingLabel="Issuing…"
      pending={pending}
      error={error}
      onConfirm={issue}
    />
  );
}
