"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SaleView, StockCheckLine, OverLimit } from "@/backend/modules/sales/schema";
import { Button } from "@/frontend/components/ui/button";
import { CancelDialog } from "./CancelDialog";
import { DiscardDialog, IssueDialog } from "./sale-actions";

type Props = { sale: Pick<SaleView, "id" | "number" | "version" | "status" | "can" | "totals">; shortages: StockCheckLine[]; creditLimit: OverLimit | null };

/** The invoice view's header actions. */
export function SaleButtons({ sale, shortages, creditLimit }: Props) {
  const router = useRouter();
  const [issuing, setIssuing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const short = shortages.length > 0;
  const link = (href: string, label: string, variant: "outline" | "default" = "outline") => (
    <Button variant={variant} nativeButton={false} render={<Link href={href} />}>
      {label}
    </Button>
  );

  return (
    <>
      {sale.can.discard && (
        <Button variant="outline" onClick={() => setDiscarding(true)}>
          Discard draft
        </Button>
      )}
      {sale.can.edit && link(`/sales/${sale.id}/edit`, "Edit draft")}
      {sale.can.amend && link(`/sales/${sale.id}/edit`, "Edit invoice")}
      {sale.can.print && sale.number && link(`/sales/${sale.id}/print`, "Print")}
      {sale.can.correct && link(`/sales/${sale.id}/return`, "Return or correct")}
      {sale.can.cancel && (
        <Button variant="outline" onClick={() => setCancelling(true)}>
          Cancel invoice
        </Button>
      )}
      {sale.status === "DRAFT" && (
        <Button disabled={!sale.can.issue || short} onClick={() => setIssuing(true)}>
          Issue invoice
        </Button>
      )}
      <IssueDialog id={sale.id} version={sale.version} total={sale.totals.total} creditLimit={creditLimit} open={issuing} onOpenChange={setIssuing} />
      <DiscardDialog id={sale.id} version={sale.version} open={discarding} onOpenChange={setDiscarding} onDiscarded={() => router.push("/sales")} />
      {cancelling && <CancelDialog id={sale.id} number={sale.number!} version={sale.version} onClose={() => setCancelling(false)} />}
    </>
  );
}
