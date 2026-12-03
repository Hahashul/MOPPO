"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/frontend/components/ui/button";
import { ConfirmDialog } from "@/frontend/components/ui/moppo/confirm-dialog";
import { setItemActiveAction } from "@/backend/modules/items/actions";

type Props = {
  id: string;
  name: string;
  isActive: boolean;
  /** Navigate here after the change; otherwise refresh the current page. */
  redirectTo?: string;
  size?: "sm" | "default";
};

export function ItemArchiveButton({
  id,
  name,
  isActive,
  redirectTo,
  size = "sm",
}: Props) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function apply(next: boolean) {
    startTransition(async () => {
      const res = await setItemActiveAction(id, next);
      if ("errors" in res) {
        toast.error(res.errors[0]);
        return;
      }
      setConfirmOpen(false);
      toast.success(next ? "Item restored." : "Item archived.");
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={isActive ? "destructive" : "outline"}
        onClick={() => (isActive ? setConfirmOpen(true) : apply(true))}
        disabled={pending}
      >
        {pending ? "Saving…" : isActive ? "Archive item" : "Restore item"}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!pending) setConfirmOpen(open);
        }}
        title={`Archive "${name}"?`}
        description="Archived items are hidden from the active list and cannot be sold. You can restore this item at any time."
        confirmLabel="Archive item"
        pendingLabel="Archiving…"
        pending={pending}
        onConfirm={() => apply(false)}
      />
    </>
  );
}
