"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SaleView, StockCheckLine } from "@/backend/modules/sales/schema";
import { Button } from "@/frontend/components/ui/button";
import { CancelDialog } from "./CancelDialog";
import { DiscardDialog, IssueDialog } from "./sale-actions";

/** "Short of: Wire 4 m, Cable 1 kg" */
export const shortOf = (shortages: StockCheckLine[]) => `Short of: ${shortages.map((s) => `${s.itemName} ${s.shortBy} ${s.unit}`).join(", ")}`;

type Props = { sale: Pick<SaleView, "id" | "number" | "version" | "status" | "can">; shortages: StockCheckLine[] };

/** The invoice view's header actions. */
export function SaleButtons({ sale, shortages }: Props) {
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
      <IssueDialog id={sale.id} version={sale.version} open={issuing} onOpenChange={setIssuing} />
      <DiscardDialog id={sale.id} version={sale.version} open={discarding} onOpenChange={setDiscarding} onDiscarded={() => router.push("/sales")} />
      {cancelling && <CancelDialog id={sale.id} number={sale.number!} version={sale.version} onClose={() => setCancelling(false)} />}
    </>
  );
}
