"use client";

import { useState } from "react";
import type { PurchaseView } from "@/backend/modules/purchases/schema";
import { Button } from "@/frontend/components/ui/button";
import { useCopyBill } from "./bill-actions";
import { CancelDialog } from "./CancelDialog";

/** The bill view's header actions. */
export function BillButtons({ bill }: { bill: Pick<PurchaseView, "id" | "number" | "version" | "can"> }) {
  const { copy, copying } = useCopyBill();
  const [cancelling, setCancelling] = useState(false);

  return (
    <>
      {bill.can.copy && (
        <Button variant="outline" disabled={copying} onClick={() => copy(bill.id)}>
          Copy to new draft
        </Button>
      )}
      {bill.can.cancel && (
        <Button variant="outline" onClick={() => setCancelling(true)}>
          Cancel bill
        </Button>
      )}
      {cancelling && <CancelDialog id={bill.id} number={bill.number!} version={bill.version} onClose={() => setCancelling(false)} />}
    </>
  );
}
