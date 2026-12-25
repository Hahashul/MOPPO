"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { getPurchaseAction, receiveNewPurchaseAction, receivePurchaseAction } from "@/backend/modules/purchases/actions";
import type { PurchaseError, PurchaseView, ReceiveResult, SaveDraftInput } from "@/backend/modules/purchases/schema";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { formatMoney } from "@/frontend/features/items/format";
import { useDryRun } from "@/frontend/features/payments/use-dry-run";
import { dateText } from "@/frontend/features/reports/format";
import { failMessage, NOT_SAVED } from "./lookups";
import { GstMissing } from "./Totals";

type BillLine = Pick<PurchaseView["lines"][number], "lineNo" | "itemName" | "quantity" | "unitName">;

type Props = {
  /** A saved draft, or a new bill that is saved and received in one go. */
  target: { id: string; version: number } | { draft: SaveDraftInput; lines: BillLine[] };
  supplierName: string;
  canEditCompany: boolean;
  /** Gets the refusal when the dialog is closed on one. */
  onClose: (refused?: Refusal) => void;
};

export type Refusal = Pick<PurchaseError, "code" | "message" | "field">;

// Display only: billed less typed, in thousandths so it is exact. 0 while the box is not a smaller number.
const shortBy = (billed: string, typed: string) =>
  typed.trim() && Number(typed) >= 0 && Number(typed) < Number(billed) ? (Math.round(Number(billed) * 1000) - Math.round(Number(typed) * 1000)) / 1000 : 0;

/** Shows what receiving will change (a dry run), then receives. Mount it to open it. */
export function ReceiveDialog({ target, supplierName, canEditCompany, onClose }: Props) {
  const router = useRouter();
  const draftLines = "draft" in target ? target.lines : null;
  const id = "id" in target ? target.id : null;
  const [billed, setBilled] = useState<BillLine[] | null>(draftLines);
  // "Already in my opening stock?", per line that asks.
  const [counted, setCounted] = useState<Record<number, boolean>>({});
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  useEffect(() => {
    if (id === null) return;
    let stale = false;
    getPurchaseAction(id)
      .then((res) => {
        if (stale) return;
        if (res.ok) setBilled(res.data.lines);
        else setRefusal(res.error);
      })
      .catch(() => !stale && setRefusal({ code: "RETRY", message: NOT_SAVED }));
    return () => {
      stale = true;
    };
  }, [id]);

  const received = (billed ?? []).map((l) => ({ lineNo: l.lineNo, quantity: typed[l.lineNo] ?? l.quantity }));
  const alreadyCounted = Object.entries(counted).map(([lineNo, yes]) => ({ lineNo: Number(lineNo), counted: yes }));
  const send = (dryRun: boolean) =>
    "id" in target
      ? receivePurchaseAction({ id: target.id, version: target.version, received, alreadyCounted, dryRun })
      : receiveNewPurchaseAction({ draft: target.draft, received, alreadyCounted, dryRun });
  const { result, checking } = useDryRun(billed && JSON.stringify([received, alreadyCounted]), async () => {
    const res = await send(true);
    return res.ok ? { ok: true as const, data: { preview: res.data } } : res;
  });
  const preview = result?.ok ? result.preview : null;
  // The last figures stay, dimmed, while the next are checked.
  const [last, setLast] = useState<Omit<ReceiveResult, "purchase"> | null>(null);
  if (preview && preview !== last) setLast(preview);
  const shown = preview ?? last;
  const asked = (shown?.lines ?? []).filter((l) => l.openingDate);
  const unanswered = asked.some((l) => counted[l.lineNo] === undefined);
  const problem: Refusal | null = refusal ?? (result && !result.ok ? (result.error as Refusal) : null);
  // "received.1.quantity" is about the second line sent.
  const wrong = /^received\.(\d+)\.quantity$/.exec(problem?.field ?? "");
  const wrongLine = wrong ? received[Number(wrong[1])]?.lineNo : undefined;

  const short = (billed ?? []).map((l) => ({ unit: l.unitName, quantity: shortBy(l.quantity, typed[l.lineNo] ?? l.quantity) })).filter((s) => s.quantity > 0);
  const oneUnit = new Set(short.map((s) => s.unit)).size === 1;
  const shortText = oneUnit ? `${Math.round(short.reduce((a, s) => a + s.quantity, 0) * 1000) / 1000} ${short[0].unit} short.` : `${short.length} lines short.`;

  function receive() {
    if (sending.current) return;
    sending.current = true;
    setRefusal(null);
    startTransition(async () => {
      try {
        const res = await send(false);
        if (!res.ok) {
          sending.current = false;
          return setRefusal(res.error);
        }
        const made = res.data.shortReturn?.number;
        const bill = res.data.purchase!;
        toast.success(made ? `Bill received. ${made} made for the short goods.` : `Bill ${bill.number} received.`);
        onClose();
        router.push(`/purchases/${bill.id}`);
      } catch {
        sending.current = false;
        setRefusal({ code: "RETRY", message: NOT_SAVED });
      }
    });
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose(problem ?? undefined)}
      title={`Receive bill from ${supplierName}?`}
      description="This puts the stock below on hand and sets each item's cost price. You can cancel the bill later."
      confirmLabel="Receive bill"
      pendingLabel="Receiving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!preview || unanswered}
      onConfirm={receive}
      className="sm:max-w-[720px]"
      error={problem && wrongLine === undefined && (problem.code === "COMPANY_PROFILE_MISSING" ? <GstMissing canEdit={canEditCompany} /> : failMessage(problem))}
    >
      {billed && shown ? (
        <>
          <div className="max-h-80 min-w-0 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">On bill</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead>On hand</TableHead>
                  <TableHead>Cost price</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {billed.map((b) => {
                  const l = shown.lines.find((x) => x.lineNo === b.lineNo);
                  const value = typed[b.lineNo] ?? b.quantity;
                  const less = shortBy(b.quantity, value);
                  return (
                    <TableRow key={b.lineNo}>
                      <TableCell className="min-w-24 whitespace-normal">{b.itemName}</TableCell>
                      <TableCell className="text-right">
                        {b.quantity} {b.unitName}
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          aria-label={`Received, ${b.itemName}`}
                          aria-invalid={wrongLine === b.lineNo || undefined}
                          inputMode="decimal"
                          value={value}
                          onChange={(e) => {
                            setRefusal(null);
                            setTyped((t) => ({ ...t, [b.lineNo]: e.target.value }));
                          }}
                          className="ml-auto h-9 w-24 text-right tabular-nums"
                        />
                        {wrongLine === b.lineNo ? (
                          <p className="mt-1 max-w-32 text-xs whitespace-normal text-destructive">{problem!.message}</p>
                        ) : (
                          less > 0 && <p className="mt-1 text-xs">{less} short</p>
                        )}
                      </TableCell>
                      <TableCell className={`whitespace-normal ${checking ? "opacity-50" : ""}`}>
                        {l && (l.tracksStock && !l.alreadyCounted ? `${l.onHandBefore ?? "—"} → ${l.onHandAfter ?? "—"} ${l.unit}` : "No stock change")}
                      </TableCell>
                      <TableCell className={`whitespace-normal ${checking ? "opacity-50" : ""}`}>
                        {l && `${formatMoney(l.costPriceBefore)} → ${formatMoney(l.costPriceAfter)}`}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          {asked.map((l) => (
            <fieldset key={l.lineNo} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <legend className="sr-only">Opening stock: {l.itemName}</legend>
              <p>
                Is {l.itemName} already in your opening stock of {dateText(l.openingDate!)}?
              </p>
              <span className="flex gap-2">
                {([true, false] as const).map((yes) => (
                  <Button
                    key={String(yes)}
                    type="button"
                    size="sm"
                    variant={counted[l.lineNo] === yes ? "default" : "outline"}
                    aria-pressed={counted[l.lineNo] === yes}
                    onClick={() => {
                      setRefusal(null);
                      setCounted((c) => ({ ...c, [l.lineNo]: yes }));
                    }}
                  >
                    {yes ? "Yes, already counted" : "No, add to stock"}
                  </Button>
                ))}
              </span>
            </fieldset>
          ))}
          {preview?.shortReturn && short.length > 0 && (
            <p className="text-sm" aria-live="polite">
              {shortText} A supplier return of {formatMoney(preview.shortReturn.total)} will be made. You will owe {formatMoney(preview.shortReturn.youWillOwe)}.
            </p>
          )}
        </>
      ) : (
        !problem && (
          <div className="space-y-2" aria-label="Loading">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        )
      )}
    </ConfirmDialog>
  );
}
