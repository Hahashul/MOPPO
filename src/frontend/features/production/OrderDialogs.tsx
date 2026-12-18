"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { cancelOrderAction, completeOrderAction, discardOrderAction, updateOrderQuantityAction } from "@/backend/modules/production/actions";
import type { OrderView, StockCheckLine } from "@/backend/modules/production/schema";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { failMessage, NOT_SAVED, QtyInput } from "./common";
import { qty } from "./format";

type Props = { order: OrderView; onClose: () => void };
type Res<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

/** Runs the dry run on open; the lines it returns, or the refusal. */
function useDryRun(run: () => Promise<Res<{ lines: StockCheckLine[]; costExcludes?: string[] }>>) {
  const [lines, setLines] = useState<StockCheckLine[] | null>(null);
  const [costExcludes, setCostExcludes] = useState<string[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    run()
      .then((res) => {
        if (stale) return;
        if (res.ok) {
          setLines(res.data.lines);
          setCostExcludes(res.data.costExcludes ?? []);
        }
        else setRefusal(failMessage(res.error));
      })
      .catch(() => !stale && setRefusal(NOT_SAVED));
    return () => {
      stale = true;
    };
    // Mounting the dialog is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { lines, refusal, costExcludes, setLines, setRefusal };
}

function StockTable({ lines }: { lines: StockCheckLine[] }) {
  return (
    <div className="max-h-80 min-w-0 overflow-y-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead>On hand</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="tabular-nums">
          {lines.map((l) => (
            <TableRow key={l.lineNo}>
              <TableCell className="min-w-24 whitespace-normal">{l.itemName}</TableCell>
              <TableCell className="whitespace-normal">
                {qty(l.onHand)} → {qty(l.onHandAfter)} {l.unit}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** A write that was refused as STALE leaves the page showing old data: reload it. */
function useWrite(onClose: () => void, done: string | ((data: never) => string)) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  function send(call: () => Promise<Res<unknown>>, after?: () => void) {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await call();
        if (!res.ok) {
          if (res.error.code === "STALE") router.refresh();
          return setError(failMessage(res.error));
        }
        toast.success(typeof done === "string" ? done : done(res.data as never));
        onClose();
        router.refresh();
        after?.();
      } catch {
        setError(NOT_SAVED);
      } finally {
        sending.current = false;
      }
    });
  }
  return { send, pending, error, setError };
}

/** Shows what completing changes (a dry run), then completes. Mount it to open it. */
export function CompleteOrderDialog({ order, onClose }: Props) {
  const { id, version } = order;
  const { lines, refusal, costExcludes } = useDryRun(() => completeOrderAction({ id, version, dryRun: true }));
  const w = useWrite(onClose, (d: { order: OrderView }) => `Order ${d.order.number} completed.`);
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !w.pending && onClose()}
      title="Complete this order?"
      description={`This takes the parts out of stock and puts ${qty(order.quantity)} ${order.outputUnitName} of ${order.outputItemName} in.`}
      confirmLabel="Complete order"
      pendingLabel="Completing…"
      destructive={false}
      pending={w.pending}
      confirmDisabled={!lines}
      onConfirm={() => w.send(() => completeOrderAction({ id, version }))}
      error={w.error ?? refusal}
      className="sm:max-w-[640px]"
    >
      {lines ? <StockTable lines={lines} /> : !refusal && <Skeleton className="h-16" aria-label="Loading" />}
      {costExcludes.length > 0 && <p className="text-sm text-warning">Cost will be left out for {costExcludes.join(", ")}: no cost price. Complete anyway?</p>}
    </ConfirmDialog>
  );
}

/** Asks for the reason, shows what cancelling changes (a dry run), then cancels. Mount it to open it. */
export function CancelOrderDialog({ order, onClose }: Props) {
  const { id, version } = order;
  const [reason, setReason] = useState("");
  // The dry run changes nothing and never stores the reason, but the input needs one.
  const { lines, refusal } = useDryRun(() => cancelOrderAction({ id, version, reason: "Preview", dryRun: true }));
  const w = useWrite(onClose, `Order ${order.number} cancelled.`);
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !w.pending && onClose()}
      title={`Cancel order ${order.number}?`}
      description="This puts the parts back and takes the finished item out. The order stays in the list as Cancelled and can't be edited."
      cancelLabel="Keep order"
      confirmLabel="Cancel order"
      pendingLabel="Cancelling…"
      pending={w.pending}
      confirmDisabled={!lines || reason.trim().length < 3}
      onConfirm={() => w.send(() => cancelOrderAction({ id, version, reason }))}
      error={w.error ?? refusal}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="cancel-reason" hint="Shown on the order.">
        <Textarea id="cancel-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      {lines ? <StockTable lines={lines} /> : !refusal && <Skeleton className="h-16" aria-label="Loading" />}
    </ConfirmDialog>
  );
}

export function DiscardOrderDialog({ order, onClose }: Props) {
  const w = useWrite(onClose, "Draft cancelled.");
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !w.pending && onClose()}
      title="Cancel this draft?"
      description="It stays in the list as Cancelled. It never got a number and changed no stock."
      cancelLabel="Keep draft"
      confirmLabel="Cancel draft"
      pendingLabel="Cancelling…"
      pending={w.pending}
      error={w.error}
      onConfirm={() => w.send(() => discardOrderAction({ id: order.id, version: order.version }))}
    />
  );
}

export function ChangeQuantityDialog({ order, onClose }: Props) {
  const [quantity, setQuantity] = useState(qty(order.quantity));
  const w = useWrite(onClose, "Quantity saved.");
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !w.pending && onClose()}
      title="Change quantity"
      description="The parts are worked out again from the new quantity."
      confirmLabel="Save quantity"
      pendingLabel="Saving…"
      destructive={false}
      pending={w.pending}
      confirmDisabled={!(Number(quantity) > 0)}
      onConfirm={() => w.send(() => updateOrderQuantityAction({ id: order.id, version: order.version, quantity }))}
      error={w.error}
    >
      <FormField label="Quantity to make" required id="change-quantity">
        <QtyInput id="change-quantity" label="Quantity to make" unit={order.outputUnitName} value={quantity} onChange={(e) => setQuantity(e.target.value)} autoFocus />
      </FormField>
    </ConfirmDialog>
  );
}
