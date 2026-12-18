"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { refreshOrderFromRecipeAction } from "@/backend/modules/production/actions";
import type { OrderView } from "@/backend/modules/production/schema";
import { Button } from "@/frontend/components/ui/button";
import { RowMenu, type RowMenuItem } from "@/frontend/components/moppo/row-menu";
import { failMessage, NOT_SAVED } from "./common";
import { CancelOrderDialog, ChangeQuantityDialog, CompleteOrderDialog, DiscardOrderDialog } from "./OrderDialogs";

type Dialog = "complete" | "quantity" | "discard" | "cancel" | null;

/** The order page's header actions. `shortage` is the line under a disabled Complete. */
export function OrderButtons({ order, shortage }: { order: OrderView; shortage: string | null }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const items: RowMenuItem[] = [];
  if (order.can.editQuantity) items.push({ label: "Change quantity", onSelect: () => setDialog("quantity") });
  if (order.can.discard) items.push({ label: "Cancel draft", destructive: true, onSelect: () => setDialog("discard") });
  if (order.can.cancel) items.push({ label: "Cancel order", destructive: true, onSelect: () => setDialog("cancel") });

  return (
    <>
      {order.can.complete && (
        <div className="flex flex-col gap-1">
          <Button disabled={Boolean(shortage)} aria-describedby={shortage ? "shortage-line" : undefined} onClick={() => setDialog("complete")} className="h-11 sm:h-9">
            Complete order
          </Button>
          {shortage && (
            <p id="shortage-line" className="text-xs text-muted-foreground">
              Short of: {shortage}
            </p>
          )}
        </div>
      )}
      {items.length > 0 && <RowMenu label="More actions" items={items} />}
      {dialog === "complete" && <CompleteOrderDialog order={order} onClose={close} />}
      {dialog === "quantity" && <ChangeQuantityDialog order={order} onClose={close} />}
      {dialog === "discard" && <DiscardOrderDialog order={order} onClose={close} />}
      {dialog === "cancel" && <CancelOrderDialog order={order} onClose={close} />}
    </>
  );
}

export function RebuildButton({ id, version }: { id: string; version: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  function rebuild() {
    startTransition(async () => {
      try {
        const res = await refreshOrderFromRecipeAction({ id, version });
        if (!res.ok) return void toast.error(failMessage(res.error));
        toast.success("Order rebuilt from the current recipe.");
        router.refresh();
      } catch {
        toast.error(NOT_SAVED);
      }
    });
  }
  return (
    <Button variant="outline" size="sm" className="mt-3" disabled={pending} onClick={rebuild}>
      {pending ? "Rebuilding…" : "Rebuild from recipe"}
    </Button>
  );
}
