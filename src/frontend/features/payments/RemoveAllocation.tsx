"use client";

import { useState } from "react";
import type { PaymentView } from "@/backend/modules/payments/schema";
import { Button } from "@/frontend/components/ui/button";
import { RemoveAllocationDialog } from "./payment-dialogs";

type Props = {
  payment: Pick<PaymentView, "id" | "number" | "version" | "direction" | "contactId">;
  allocationId: string;
  documentNumber: string | null;
};

export function RemoveAllocation({ payment, allocationId, documentNumber }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} aria-label={`Remove allocation to ${documentNumber ?? "document"}`}>
        Remove
      </Button>
      {open && <RemoveAllocationDialog payment={payment} allocationId={allocationId} documentNumber={documentNumber} onClose={() => setOpen(false)} />}
    </>
  );
}
