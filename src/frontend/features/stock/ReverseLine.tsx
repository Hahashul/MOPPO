"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { reverseMovementAction } from "@/backend/modules/stock/actions";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { RowMenu } from "@/frontend/components/moppo/row-menu";

/** The ⋯ menu on a ledger line: Reverse, confirmed with the service's own preview. */
export function ReverseLine({ movementId, itemName, label }: { movementId: string; itemName: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function ask() {
    startTransition(async () => {
      const res = await reverseMovementAction({ movementId, dryRun: true });
      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }
      const { onHandBefore, onHandAfter, unit } = res.data;
      setPreview(`Stock goes from ${onHandBefore} to ${onHandAfter} ${unit}.`);
      setError(null);
      setOpen(true);
    });
  }

  function reverse() {
    setError(null);
    startTransition(async () => {
      const res = await reverseMovementAction({ movementId }).catch(() => null);
      if (!res) return setError("Not saved. Try again.");
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      setOpen(false);
      toast.success(`Stock updated: ${itemName} now ${res.data.onHandAfter} ${res.data.unit}`);
      router.refresh();
    });
  }

  return (
    <>
      <RowMenu label={label} items={[{ label: "Reverse", onSelect: ask }]} />
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => !pending && setOpen(next)}
        title="Reverse this line?"
        description={preview}
        confirmLabel="Reverse"
        pendingLabel="Reversing…"
        destructive={false}
        pending={pending}
        error={error}
        onConfirm={reverse}
      />
    </>
  );
}
