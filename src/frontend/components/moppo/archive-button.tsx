"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/frontend/components/ui/button";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";

type Props = {
  id: string;
  name: string;
  noun: string;
  isActive: boolean;
  action: (id: string, isActive: boolean) => Promise<{ ok: true } | { errors: string[] }>;
};

/** Archive (after a confirm) or restore one record, then refresh the page. */
export function ArchiveButton({ id, name, noun, isActive, action }: Props) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function apply(next: boolean) {
    startTransition(async () => {
      const res = await action(id, next);
      if ("errors" in res) {
        toast.error(res.errors[0]);
        return;
      }
      setConfirmOpen(false);
      toast.success(next ? `${noun[0].toUpperCase()}${noun.slice(1)} restored.` : `${noun[0].toUpperCase()}${noun.slice(1)} archived.`);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => (isActive ? setConfirmOpen(true) : apply(true))}
        disabled={pending}
      >
        {pending && !confirmOpen ? "Saving…" : isActive ? "Archive" : "Restore"}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => !pending && setConfirmOpen(open)}
        title={`Archive ${name}?`}
        description="It disappears from lists. You can restore it from Archived."
        confirmLabel="Archive"
        pendingLabel="Archiving…"
        destructive={false}
        pending={pending}
        onConfirm={() => apply(false)}
      />
    </>
  );
}
