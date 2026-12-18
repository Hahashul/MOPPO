"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setRecipeActiveAction } from "@/backend/modules/production/actions";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { RowMenu, type RowMenuItem } from "@/frontend/components/moppo/row-menu";
import { failMessage, NOT_SAVED } from "./common";

type Props = { id: string; name: string; open: boolean; onOpenChange: (open: boolean) => void; onDone: () => void };

export function ArchiveRecipeDialog({ id, name, open, onOpenChange, onDone }: Props) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function archive() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await setRecipeActiveAction({ id, isActive: false });
        if (!res.ok) return setError(failMessage(res.error));
        onOpenChange(false);
        toast.success("Recipe archived.");
        onDone();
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
      title="Archive this recipe?"
      description={`Orders already made keep their parts. You can't use the recipe for ${name} for new orders until you restore it.`}
      cancelLabel="Keep recipe"
      confirmLabel="Archive"
      pendingLabel="Archiving…"
      destructive={false}
      pending={pending}
      error={error}
      onConfirm={archive}
    />
  );
}

/** Restore has no question to ask: it just does it. */
export function useRestoreRecipe(onDone: () => void) {
  const [restoring, startTransition] = useTransition();
  function restore(id: string) {
    startTransition(async () => {
      try {
        const res = await setRecipeActiveAction({ id, isActive: true });
        if (!res.ok) return void toast.error(failMessage(res.error));
        toast.success("Recipe restored.");
        onDone();
      } catch {
        toast.error(NOT_SAVED);
      }
    });
  }
  return { restore, restoring };
}

export function RecipeRowMenu({ row, canArchive }: { row: { id: string; outputItemName: string; isActive: boolean }; canArchive: boolean }) {
  const router = useRouter();
  const [archiving, setArchiving] = useState(false);
  const { restore } = useRestoreRecipe(() => router.refresh());
  const items: RowMenuItem[] = [{ label: "Edit", href: `/production/recipes/${row.id}/edit` }];
  if (canArchive) {
    items.push(row.isActive ? { label: "Archive", onSelect: () => setArchiving(true) } : { label: "Restore", onSelect: () => restore(row.id) });
  }
  return (
    <>
      <RowMenu label={`Actions for the recipe for ${row.outputItemName}`} items={items} />
      <ArchiveRecipeDialog id={row.id} name={row.outputItemName} open={archiving} onOpenChange={setArchiving} onDone={() => router.refresh()} />
    </>
  );
}
