"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/frontend/components/ui/button";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { RowMenu } from "@/frontend/components/moppo/row-menu";

type Result = { ok: true } | { errors: string[] };

type Target = {
  id: string;
  name: string;
  noun: string;
  isActive: boolean;
  /** Archive (false) or restore (true). */
  action: (id: string, isActive: boolean) => Promise<Result>;
  /** Permanent delete; the server refuses while the record is still in use. */
  deleteAction: (id: string) => Promise<Result>;
};

/**
 * Archive after a confirm, restore straight away, delete permanently after a
 * warning. After a delete, go to `listHref` (from a view page) or refresh the list.
 */
function useRecordActions({ id, name, noun, isActive, action, deleteAction }: Target, listHref?: string) {
  const router = useRouter();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [archiving, startArchive] = useTransition();
  const [deleting, startDelete] = useTransition();
  const busy = archiving || deleting;
  const Noun = noun[0].toUpperCase() + noun.slice(1);

  function setActive(next: boolean) {
    startArchive(async () => {
      const res = await action(id, next);
      if ("errors" in res) {
        toast.error(res.errors[0]);
        return;
      }
      setArchiveOpen(false);
      setDeleteOpen(false);
      toast.success(next ? `${Noun} restored.` : `${Noun} archived.`);
      router.refresh();
    });
  }

  function remove() {
    setDeleteError(null);
    startDelete(async () => {
      const res = await deleteAction(id).catch(() => ({ errors: ["Not saved. Try again."] }));
      if ("errors" in res) {
        // A guard refusal: keep the record and say why in the dialog.
        setDeleteError(res.errors[0]);
        return;
      }
      setDeleteOpen(false);
      toast.success(`${name} deleted.`);
      if (listHref) router.push(listHref);
      else router.refresh();
    });
  }

  const dialogs = (
    <>
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={(open) => !busy && setArchiveOpen(open)}
        title={`Archive ${name}?`}
        description="It disappears from lists. You can restore it from Archived."
        confirmLabel="Archive"
        pendingLabel="Archiving…"
        destructive={false}
        pending={archiving}
        onConfirm={() => setActive(false)}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (busy) return;
          setDeleteOpen(open);
          setDeleteError(null);
        }}
        title={`Delete "${name}" permanently?`}
        description={`This permanently deletes the ${noun} and all its details. It can't be undone.${
          isActive ? " If you only want it out of the way, archive it instead." : ""
        }`}
        error={deleteError}
        confirmLabel="Delete permanently"
        pendingLabel={deleting ? "Deleting…" : "Delete permanently"}
        pending={busy}
        onConfirm={remove}
        secondary={
          isActive ? { label: archiving ? "Archiving…" : "Archive instead", onClick: () => setActive(false) } : undefined
        }
      />
    </>
  );

  return {
    busy,
    requestArchive: () => (isActive ? setArchiveOpen(true) : setActive(true)),
    requestDelete: () => setDeleteOpen(true),
    dialogs,
  };
}

/** View-page buttons: Archive/Restore and a red Delete, for OWNER/ADMIN. */
export function RecordButtons({ listHref, ...target }: Target & { listHref: string }) {
  const { busy, requestArchive, requestDelete, dialogs } = useRecordActions(target, listHref);
  return (
    <>
      <Button type="button" variant="outline" onClick={requestArchive} disabled={busy}>
        {target.isActive ? "Archive" : "Restore"}
      </Button>
      <Button type="button" variant="destructive" onClick={requestDelete} disabled={busy}>
        Delete
      </Button>
      {dialogs}
    </>
  );
}

/** ⋯ menu for a contact or item row: Edit; for OWNER/ADMIN also Archive/Restore and Delete. */
export function RecordRowMenu({ editHref, canManage, ...target }: Target & { editHref: string; canManage: boolean }) {
  const { requestArchive, requestDelete, dialogs } = useRecordActions(target);
  return (
    <>
      <RowMenu
        label={`Actions for ${target.name}`}
        items={[
          { label: "Edit", href: editHref },
          ...(canManage
            ? [
                { label: target.isActive ? "Archive" : "Restore", onSelect: requestArchive },
                { label: "Delete", destructive: true, onSelect: requestDelete },
              ]
            : []),
        ]}
      />
      {dialogs}
    </>
  );
}
