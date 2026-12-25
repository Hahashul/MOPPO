"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { cancelChallanAction, makeInvoiceFromChallanAction, recordChallanReturnAction } from "@/backend/modules/challans/actions";
import type { ChallanView } from "@/backend/modules/challans/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { failMessage, NOT_SAVED } from "@/frontend/features/sales/lookups";

/** The challan view's header actions. */
export function ChallanButtons({ challan }: { challan: ChallanView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState<"return" | "cancel" | null>(null);
  // Line number → the total that has come back so far.
  const [back, setBack] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const { id, version, number, can } = challan;

  function run(write: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await write();
      } catch {
        toast.error(NOT_SAVED);
      }
    });
  }

  function open(what: "return" | "cancel") {
    setError(null);
    setBack(Object.fromEntries(challan.lines.map((l) => [l.lineNo, l.returned])));
    setAsking(what);
  }

  const saveReturn = () =>
    run(async () => {
      const lines = challan.lines.map((l) => ({ lineNo: l.lineNo, returned: (back[l.lineNo] ?? "").trim() || "0" }));
      const res = await recordChallanReturnAction({ id, version, lines });
      if (!res.ok) return setError(failMessage(res.error));
      toast.success("Return saved.");
      setAsking(null);
      router.refresh();
    });

  const cancel = () =>
    run(async () => {
      const res = await cancelChallanAction({ id, version });
      if (!res.ok) return setError(failMessage(res.error));
      toast.success(`Challan ${number} cancelled.`);
      setAsking(null);
      router.refresh();
    });

  const makeInvoice = () =>
    run(async () => {
      const res = await makeInvoiceFromChallanAction({ id, version });
      if (!res.ok) {
        toast.error(failMessage(res.error));
        return router.refresh();
      }
      toast.success("Draft invoice ready.");
      router.push(`/sales/${res.data.saleId}`);
    });

  return (
    <>
      {can.cancel && (
        <Button variant="outline" disabled={pending} onClick={() => open("cancel")}>
          Cancel challan
        </Button>
      )}
      {can.edit && (
        <Button variant="outline" nativeButton={false} render={<Link href={`/challans/${id}/edit`} />}>
          Edit
        </Button>
      )}
      <Button variant="outline" nativeButton={false} render={<Link href={`/challans/${id}/print`} />}>
        Print
      </Button>
      {can.recordReturn && (
        <Button variant="outline" disabled={pending} onClick={() => open("return")}>
          Record return
        </Button>
      )}
      {can.makeInvoice && (
        <Button disabled={pending} onClick={makeInvoice}>
          Make invoice
        </Button>
      )}

      <ConfirmDialog
        open={asking === "return"}
        onOpenChange={(o) => !o && !pending && setAsking(null)}
        title={`What has come back on ${number}?`}
        description="Type the total that has come back so far on each line, not only this trip."
        confirmLabel="Save return"
        pendingLabel="Saving…"
        pending={pending}
        onConfirm={saveReturn}
        error={error}
        className="sm:max-w-[480px]"
      >
        <div className="max-h-72 space-y-3 overflow-y-auto">
          {challan.lines.map((l) => (
            <FormField key={l.lineNo} label={`${l.itemName} (sent ${l.quantity} ${l.unitName})`} id={`back-${l.lineNo}`}>
              <Input id={`back-${l.lineNo}`} inputMode="decimal" autoComplete="off" value={back[l.lineNo] ?? ""} onChange={(e) => setBack((b) => ({ ...b, [l.lineNo]: e.target.value }))} className="h-9 tabular-nums" />
            </FormField>
          ))}
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === "cancel"}
        onOpenChange={(o) => !o && !pending && setAsking(null)}
        title={`Cancel challan ${number}?`}
        description="It stays in the list as Cancelled and can't be edited."
        cancelLabel="Keep challan"
        confirmLabel="Cancel challan"
        pendingLabel="Cancelling…"
        pending={pending}
        destructive
        onConfirm={cancel}
        error={error}
      />
    </>
  );
}
