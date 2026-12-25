"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { cancelSupplierReturnAction, setSupplierCreditNoteAction } from "@/backend/modules/notes/actions";
import type { SupplierReturnView } from "@/backend/modules/notes/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { formatMoney } from "@/frontend/features/items/format";
import { NOT_SAVED } from "@/frontend/features/notes/labels";
import { CancelNoteDialog } from "@/frontend/features/notes/NoteButtons";

export function SupplierReturnButtons({ note }: { note: SupplierReturnView }) {
  const [open, setOpen] = useState<"cancel" | "credit" | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <Button variant="outline" nativeButton={false} render={<Link href={`/supplier-returns/${note.id}/print`} />}>
        Print
      </Button>
      {note.can.cancel && (
        <Button variant="outline" onClick={() => setOpen("cancel")}>
          Cancel return
        </Button>
      )}
      {note.can.supplierNote && (
        <Button variant={note.waiting ? "default" : "outline"} onClick={() => setOpen("credit")}>
          {note.supplierNoteNo ? "Change supplier credit note" : "Add supplier credit note"}
        </Button>
      )}
      {open === "cancel" && (
        <CancelNoteDialog
          note={note}
          description={
            note.short
              ? "You will owe the full bill again. Stock doesn't change. If the missing goods came, add them in Stock."
              : "The bill goes back to what it was before this return. The number is kept."
          }
          label="Cancel return"
          cancel={cancelSupplierReturnAction}
          onClose={close}
        />
      )}
      {open === "credit" && <CreditNoteDialog note={note} onClose={close} />}
    </>
  );
}

function CreditNoteDialog({ note, onClose }: { note: SupplierReturnView; onClose: () => void }) {
  const router = useRouter();
  const [supplierNoteNo, setNo] = useState(note.supplierNoteNo ?? "");
  const [supplierNoteDate, setDate] = useState(note.supplierNoteDate ?? "");
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function save() {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await setSupplierCreditNoteAction({ id: note.id, version: note.version, supplierNoteNo, supplierNoteDate });
        if (!res.ok) {
          sending.current = false;
          return setError(res.error.code === "RETRY" ? { message: NOT_SAVED } : res.error);
        }
        const month = res.data.gstMonth;
        // A date in a closed GST month counts in the first open one: say which.
        toast.success(
          month && month !== supplierNoteDate.slice(0, 7)
            ? `Saved. ${monthName(supplierNoteDate.slice(0, 7))} is closed, so this GST counts in ${monthName(month)}.`
            : "Supplier credit note saved."
        );
        onClose();
        router.refresh();
      } catch {
        sending.current = false;
        setError({ message: NOT_SAVED });
      }
    });
  }

  const on = (field: string) => (error?.field === field ? error.message : undefined);
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !pending && onClose()}
      title="Supplier credit note"
      description={`Our total is ${formatMoney(note.totals.total)}. Check it matches theirs.`}
      confirmLabel="Save"
      pendingLabel="Saving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!supplierNoteNo.trim() || !supplierNoteDate}
      onConfirm={save}
      error={error && !["supplierNoteNo", "supplierNoteDate"].includes(error.field ?? "") ? error.message : null}
    >
      <FormField label="Supplier's credit note no." required id="supplierNoteNo" error={on("supplierNoteNo")}>
        <Input id="supplierNoteNo" maxLength={40} autoComplete="off" value={supplierNoteNo} onChange={(e) => setNo(e.target.value)} />
      </FormField>
      <FormField label="Date" required id="supplierNoteDate" error={on("supplierNoteDate")}>
        <DateBox label="Supplier's credit note date" id="supplierNoteDate" min={note.billDate} value={supplierNoteDate} onChange={(v) => setDate(v)} />
      </FormField>
    </ConfirmDialog>
  );
}

const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", timeZone: "UTC" });
