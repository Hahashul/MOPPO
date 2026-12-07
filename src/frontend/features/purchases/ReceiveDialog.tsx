"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { receivePurchaseAction } from "@/backend/modules/purchases/actions";
import type { PurchaseError, ReceiveResult } from "@/backend/modules/purchases/schema";
import { Button } from "@/frontend/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/frontend/components/ui/dialog";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { formatMoney } from "@/frontend/features/items/format";
import { failMessage, NOT_SAVED } from "./lookups";
import { GstMissing } from "./Totals";

type Props = {
  id: string;
  version: number;
  supplierName: string;
  canEditCompany: boolean;
  onClose: () => void;
};

type Refusal = Pick<PurchaseError, "code" | "message">;

/** Shows what receiving will change (a dry run), then receives. Mount it to open it. */
export function ReceiveDialog({ id, version, supplierName, canEditCompany, onClose }: Props) {
  const router = useRouter();
  const [lines, setLines] = useState<ReceiveResult["lines"] | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  useEffect(() => {
    let stale = false;
    receivePurchaseAction({ id, version, dryRun: true })
      .then((res) => {
        if (stale) return;
        if (res.ok) setLines(res.data.lines);
        else setRefusal(res.error);
      })
      .catch(() => !stale && setRefusal({ code: "RETRY", message: NOT_SAVED }));
    return () => {
      stale = true;
    };
  }, [id, version]);

  function receive() {
    if (sending.current) return;
    sending.current = true;
    setRefusal(null);
    startTransition(async () => {
      try {
        const res = await receivePurchaseAction({ id, version });
        if (!res.ok) {
          sending.current = false;
          return setRefusal(res.error);
        }
        toast.success(`Bill ${res.data.purchase.number} received.`);
        onClose();
        router.push(`/purchases/${id}`);
      } catch {
        sending.current = false;
        setRefusal({ code: "RETRY", message: NOT_SAVED });
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="p-6 sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>Receive bill from {supplierName}?</DialogTitle>
          <DialogDescription>
            This puts the stock below on hand and sets each item&apos;s cost price. You can cancel the bill later.
          </DialogDescription>
        </DialogHeader>
        {lines ? (
          <div className="max-h-80 min-w-0 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>On hand</TableHead>
                  <TableHead>Cost price</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {lines.map((l) => (
                  <TableRow key={l.lineNo}>
                    <TableCell className="min-w-28 whitespace-normal">{l.itemName}</TableCell>
                    <TableCell className="whitespace-normal">
                      {l.tracksStock ? `${l.onHandBefore} → ${l.onHandAfter} ${l.unit}` : "No stock change"}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {formatMoney(l.costPriceBefore)} → {formatMoney(l.costPriceAfter)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          !refusal && (
            <div className="space-y-2" aria-label="Loading">
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
            </div>
          )
        )}
        {refusal && (
          <p role="alert" className="text-sm text-destructive">
            {refusal.code === "COMPANY_PROFILE_MISSING" ? <GstMissing canEdit={canEditCompany} /> : failMessage(refusal)}
          </p>
        )}
        <DialogFooter className="-mx-6 -mb-6 px-6 py-4">
          {/* First in the footer, so it takes the initial focus. */}
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={receive} disabled={pending || !lines}>
            {pending ? "Receiving…" : "Receive bill"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
