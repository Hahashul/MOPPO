"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { cancelOrderAction, cancelRunAction, closeOrderAction, completeOrderAction, discardOrderAction, finishRunAction, updateOrderQuantityAction } from "@/backend/modules/production/actions";
import type { OrderView, RunView, StockCheckLine } from "@/backend/modules/production/schema";
import { Input } from "@/frontend/components/ui/input";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { formatMoney } from "@/frontend/features/items/format";
import { useDryRun as useLiveCheck } from "@/frontend/features/payments/use-dry-run";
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

const indiaToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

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
function useWrite(onClose: () => void, done: string | ((data: never) => string), staleText?: string) {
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
          if (res.error.code === "STALE") {
            router.refresh();
            return setError(staleText ?? failMessage(res.error));
          }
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
  const rest = order.status === "PART_DONE";
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !w.pending && onClose()}
      title={rest ? "Finish the rest?" : "Complete this order?"}
      description={
        rest
          ? `This makes the last ${qty(order.leftQuantity)}, none rejected.`
          : `This takes the parts out of stock and puts ${qty(order.quantity)} ${order.outputUnitName} of ${order.outputItemName} in.`
      }
      confirmLabel={rest ? "Finish the rest" : "Complete order"}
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
  const save = () => w.send(() => updateOrderQuantityAction({ id: order.id, version: order.version, quantity }));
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
      onConfirm={save}
      error={w.error}
    >
      <FormField label="Quantity to make" required id="change-quantity">
        <QtyInput id="change-quantity" label="Quantity to make" unit={order.outputUnitName} value={quantity} onChange={(e) => setQuantity(e.target.value)} onKeyDown={(e) => e.key === "Enter" && Number(quantity) > 0 && !w.pending && save()} autoFocus />
      </FormField>
    </ConfirmDialog>
  );
}

/** One run of good and rejected pieces, checked as it is typed. Mount it to open it. */
export function FinishSomeDialog({ order, onClose }: Props) {
  const { id, version } = order;
  const [good, setGood] = useState("");
  const [rejected, setRejected] = useState("");
  const [date, setDate] = useState(indiaToday);
  const [note, setNote] = useState("");
  const goodBox = useRef<HTMLInputElement>(null);
  // One per intended run, kept across retries so it is never saved twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const input = { id, version, requestId, good, rejected, date, note };
  const typed = Number(good) + Number(rejected) > 0;
  const { result, checking } = useLiveCheck(typed ? [version, good, rejected, date].join("|") : null, async () => {
    const res = await finishRunAction({ ...input, dryRun: true });
    return res.ok ? { ok: true as const, data: { preview: res.data } } : res;
  });
  const w = useWrite(
    onClose,
    (d: { order: OrderView }) =>
      d.order.status === "COMPLETED" ? `Order ${d.order.number} completed.` : `${qty(good || "0")} made. ${qty(d.order.madeQuantity)} of ${qty(d.order.quantity)} done.`,
    "Someone else saved a run. Check what is left.",
  );
  const check = result?.ok ? result.preview : null;
  const run = check?.run;
  const save = () => check && !w.pending && w.send(() => finishRunAction(input));
  const change = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    w.setError(null);
  };
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !w.pending && onClose()}
      title="Finish some"
      confirmLabel="Save run"
      pendingLabel="Saving…"
      destructive={false}
      pending={w.pending}
      confirmDisabled={!check}
      onConfirm={save}
      error={w.error ?? (result && !result.ok ? failMessage(result.error) : null)}
      className="sm:max-w-[640px]"
      initialFocus={goodBox}
    >
      <div className="grid gap-4 sm:grid-cols-2" onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), save())}>
        <FormField label="Good pieces" id="run-good" hint={`${qty(order.leftQuantity)} left to make.`}>
          <QtyInput ref={goodBox} id="run-good" label="Good pieces" unit={order.outputUnitName} value={good} onChange={change(setGood)} />
        </FormField>
        <FormField label="Rejected pieces" optional id="run-rejected" hint="Their parts are used up. Nothing is added to stock.">
          <QtyInput id="run-rejected" label="Rejected pieces" unit={order.outputUnitName} value={rejected} onChange={change(setRejected)} />
        </FormField>
        <FormField label="Date" id="run-date">
          <DateBox label="Date" id="run-date" value={date} max={indiaToday()} onChange={(v) => change(setDate)({ target: { value: v } })} />
        </FormField>
        <FormField label="Note" optional id="run-note">
          <Input id="run-note" value={note} maxLength={500} onChange={change(setNote)} />
        </FormField>
      </div>
      {checking && <Skeleton className="h-16" aria-label="Loading" />}
      {check && run && (
        <div className="min-w-0 space-y-2 text-sm tabular-nums" aria-live="polite">
          <p>
            After this: {qty(run.madeAfter)} of {qty(order.quantity)} made, {qty(run.rejectedAfter)} rejected
          </p>
          <StockTable lines={check.lines} />
          {Number(run.good) === 0 ? (
            <p>Nothing is added to stock. The item&apos;s cost stays the same.</p>
          ) : (
            run.costPerPiece && (
              <p>
                Cost per piece {formatMoney(run.costPerPiece)}, rejects included.{" "}
                {run.newItemCost && run.itemCost ? `The item's cost changes from ${formatMoney(run.itemCost)} to ${formatMoney(run.newItemCost)}.` : "The item's cost stays the same."}
              </p>
            )
          )}
          {check.costExcludes.length > 0 && (
            <p className="text-warning">Cost will be left out for {check.costExcludes.join(", ")}: no cost price. The item&apos;s cost stays the same.</p>
          )}
        </div>
      )}
    </ConfirmDialog>
  );
}

/** Ends a part-done order short, with a reason. Mount it to open it. */
export function CloseOrderDialog({ order, onClose }: Props) {
  const [reason, setReason] = useState("");
  const w = useWrite(onClose, `Order ${order.number} closed.`);
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !w.pending && onClose()}
      title={`Close order ${order.number}?`}
      description={`${qty(order.madeQuantity)} of ${qty(order.quantity)} made. The last ${qty(order.leftQuantity)} won't be made. Stock doesn't change.`}
      cancelLabel="Keep open"
      confirmLabel="Close order"
      pendingLabel="Closing…"
      destructive={false}
      pending={w.pending}
      confirmDisabled={reason.trim().length < 3}
      onConfirm={() => w.send(() => closeOrderAction({ id: order.id, version: order.version, reason }))}
      error={w.error}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="close-reason" hint="Shown on the order.">
        <Textarea id="close-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
    </ConfirmDialog>
  );
}

/** Takes back the last run, after a dry run of what that changes. Mount it to open it. */
export function CancelRunDialog({ order, run, onClose }: Props & { run: RunView }) {
  const ref = { id: order.id, version: order.version, runNo: run.runNo };
  const [reason, setReason] = useState("");
  const { lines, refusal } = useDryRun(() => cancelRunAction({ ...ref, reason: "Preview", dryRun: true }));
  const w = useWrite(onClose, `Run ${run.runNo} cancelled.`);
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !w.pending && onClose()}
      title={`Cancel run ${run.runNo}?`}
      description={`This puts its parts back and takes ${qty(run.good)} good pieces out. The order goes back to Part done.${order.itemCost ? ` The item's cost stays at ${formatMoney(order.itemCost)}.` : ""}`}
      cancelLabel="Keep run"
      confirmLabel="Cancel run"
      pendingLabel="Cancelling…"
      pending={w.pending}
      confirmDisabled={!lines || reason.trim().length < 3}
      onConfirm={() => w.send(() => cancelRunAction({ ...ref, reason }))}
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
