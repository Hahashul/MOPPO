"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { makeBillFromOrderAction, setPurchaseOrderStatusAction } from "@/backend/modules/purchase-orders/actions";
import type { OrderView, PoStatus } from "@/backend/modules/purchase-orders/schema";
import { Button } from "@/frontend/components/ui/button";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { failMessage, NOT_SAVED } from "@/frontend/features/purchases/lookups";

/** The order view's header actions. */
export function OrderButtons({ order }: { order: Pick<OrderView, "id" | "number" | "version" | "can"> }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState<"CLOSED" | "CANCELLED" | null>(null);
  const { id, version, number, can } = order;

  function run(write: () => Promise<void>) {
    startTransition(async () => {
      try {
        await write();
      } catch {
        toast.error(NOT_SAVED);
      }
    });
  }

  const mark = (status: PoStatus) =>
    run(async () => {
      const res = await setPurchaseOrderStatusAction({ id, version, status });
      if (!res.ok) toast.error(failMessage(res.error));
      router.refresh();
    });

  const makeBill = () =>
    run(async () => {
      const res = await makeBillFromOrderAction({ id, version });
      if (!res.ok) {
        toast.error(failMessage(res.error));
        return router.refresh();
      }
      toast.success("Draft bill ready. Type the supplier's bill number, then receive it.");
      router.push(`/purchases/${res.data.purchaseId}/edit`);
    });

  const button = (label: string, onClick: () => void) => (
    <Button variant="outline" disabled={pending} onClick={onClick}>
      {label}
    </Button>
  );

  return (
    <>
      {can.send && button("Mark sent", () => mark("SENT"))}
      {can.reopen && button("Reopen", () => mark("SENT"))}
      {can.close && button("Close order", () => setAsking("CLOSED"))}
      {can.cancel && button("Cancel order", () => setAsking("CANCELLED"))}
      {can.edit && (
        <Button variant="outline" nativeButton={false} render={<Link href={`/purchase-orders/${id}/edit`} />}>
          Edit
        </Button>
      )}
      <Button variant="outline" nativeButton={false} render={<Link href={`/purchase-orders/${id}/print`} />}>
        Print
      </Button>
      {can.makeBill && (
        <Button disabled={pending} onClick={makeBill}>
          Make bill
        </Button>
      )}
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={asking === "CLOSED" ? `Close order ${number}?` : `Cancel order ${number}?`}
        description={asking === "CLOSED" ? "Nothing more is expected on it. You can reopen it later." : "The order is called off. You can reopen it later."}
        cancelLabel="Keep it open"
        confirmLabel={asking === "CLOSED" ? "Close order" : "Cancel order"}
        destructive={asking === "CANCELLED"}
        onConfirm={() => {
          const status = asking!;
          setAsking(null);
          mark(status);
        }}
      />
    </>
  );
}
