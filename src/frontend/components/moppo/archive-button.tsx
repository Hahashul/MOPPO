"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/frontend/components/ui/button";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { RowMenu } from "@/frontend/components/moppo/row-menu";

type ArchiveAction = (id: string, isActive: boolean) => Promise<{ ok: true } | { errors: string[] }>;

type Target = { id: string; name: string; noun: string; isActive: boolean; action: ArchiveAction };

/** Archive after a confirm, restore straight away; then refresh the page. */
function useArchive({ id, name, noun, isActive, action }: Target) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const Noun = noun[0].toUpperCase() + noun.slice(1);

  function apply(next: boolean) {
    startTransition(async () => {
      const res = await action(id, next);
      if ("errors" in res) {
        toast.error(res.errors[0]);
        return;
      }
      setConfirmOpen(false);
      toast.success(next ? `${Noun} restored.` : `${Noun} archived.`);
      router.refresh();
    });
  }

  const dialog = (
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
  );

  return { pending, request: () => (isActive ? setConfirmOpen(true) : apply(true)), dialog };
}

export function ArchiveButton(props: Target) {
  const { pending, request, dialog } = useArchive(props);
  return (
    <>
      <Button type="button" variant="outline" onClick={request} disabled={pending}>
        {props.isActive ? "Archive" : "Restore"}
      </Button>
      {dialog}
    </>
  );
}

/** ⋯ menu for a contact or item row: Edit, Archive/Restore. */
export function RecordRowMenu({ editHref, canArchive, ...target }: Target & { editHref: string; canArchive: boolean }) {
  const { request, dialog } = useArchive(target);
  return (
    <>
      <RowMenu
        label={`Actions for ${target.name}`}
        items={[
          { label: "Edit", href: editHref },
          ...(canArchive ? [{ label: target.isActive ? "Archive" : "Restore", onSelect: request }] : []),
        ]}
      />
      {dialog}
    </>
  );
}
