"use client";

import Link from "next/link";
import { useState } from "react";
import type { PaymentView } from "@/backend/modules/payments/schema";
import { Button } from "@/frontend/components/ui/button";
import { AllocateDialog, CancelPaymentDialog, ChangeAccountDialog } from "./payment-dialogs";

/** The payment view's header actions. */
export function PaymentButtons({ payment }: { payment: Pick<PaymentView, "id" | "number" | "version" | "direction" | "contactId" | "can" | "onAccount" | "isRefund" | "setOffWith" | "mode" | "account"> }) {
  const [cancelling, setCancelling] = useState(false);
  const [allocating, setAllocating] = useState(false);
  const [changing, setChanging] = useState(false);
  const spare = Number(payment.onAccount) > 0;
  return (
    <>
      {payment.can.allocate && spare && (
        <Button variant="outline" onClick={() => setAllocating(true)}>
          Settle {payment.direction === "RECEIVED" ? "invoices" : "bills"}
        </Button>
      )}
      {payment.can.changeAccount && (
        <Button variant="outline" onClick={() => setChanging(true)}>
          Change account
        </Button>
      )}
      {payment.can.cancel && (
        <Button variant="outline" onClick={() => setCancelling(true)}>
          Cancel {payment.isRefund ? "refund" : payment.direction === "RECEIVED" ? "receipt" : "payment"}
        </Button>
      )}
      <Button variant="ghost" nativeButton={false} render={<Link href={`/payments${payment.direction === "PAID" ? "?direction=PAID" : ""}`} />}>
        All payments
      </Button>
      {allocating && <AllocateDialog payment={payment} onClose={() => setAllocating(false)} />}
      {changing && <ChangeAccountDialog payment={payment} onClose={() => setChanging(false)} />}
      {cancelling && <CancelPaymentDialog payment={payment} onClose={() => setCancelling(false)} />}
    </>
  );
}
