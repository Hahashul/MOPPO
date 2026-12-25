"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { cancelNoteAction } from "@/backend/modules/notes/actions";
import type { CancelNoteResult, NoteView } from "@/backend/modules/notes/schema";
import { Button } from "@/frontend/components/ui/button";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { NOT_SAVED } from "./labels";

export function NoteButtons({ note }: { note: NoteView }) {
  const [cancelling, setCancelling] = useState(false);
  return (
    <>
      <Button variant="outline" nativeButton={false} render={<Link href={`/notes/${note.id}/print`} />}>
        Print
      </Button>
      {note.can.cancel && (
        <Button variant="outline" onClick={() => setCancelling(true)}>
          Cancel note
        </Button>
      )}
      {cancelling && <CancelNoteDialog note={note} onClose={() => setCancelling(false)} />}
    </>
  );
}

/** The reason, what leaves stock (a dry run), then the cancel. */
function CancelNoteDialog({ note, onClose }: { note: NoteView; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [stock, setStock] = useState<CancelNoteResult["stock"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  const { id, version } = note;

  useEffect(() => {
    let stale = false;
    cancelNoteAction({ id, version, dryRun: true })
      .then((res) => {
        if (stale) return;
        if (res.ok) setStock(res.data.stock);
        else setError(res.error.message);
      })
      .catch(() => !stale && setError(NOT_SAVED));
    return () => {
      stale = true;
    };
  }, [id, version]);

  function cancel() {
    if (sending.current || !stock) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await cancelNoteAction({ id, version, reason });
        if (!res.ok) {
          sending.current = false;
          return setError(res.error.code === "RETRY" ? NOT_SAVED : res.error.message);
        }
        toast.success(`${note.number} cancelled.`);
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
      title={`Cancel ${note.number}?`}
      description="The invoice goes back to what it was before this note. The number is kept."
      cancelLabel="Keep note"
      confirmLabel="Cancel note"
      pendingLabel="Cancelling…"
      pending={pending}
      confirmDisabled={!stock || reason.trim().length < 3}
      onConfirm={cancel}
      error={error}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="cancel-reason">
        <Textarea id="cancel-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      {stock ? (
        <div className="max-h-60 min-w-0 overflow-y-auto">
          {stock.length === 0 ? (
            <p className="text-sm text-muted-foreground">No stock changes.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Stock change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {stock.map((l) => (
                  <TableRow key={l.itemId}>
                    <TableCell className="whitespace-normal">{l.itemName}</TableCell>
                    <TableCell className="whitespace-normal">
                      {l.quantity} {l.unit}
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
