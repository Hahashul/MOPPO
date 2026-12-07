"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PurchaseList } from "@/backend/modules/purchases/schema";
import { RowMenu, type RowMenuItem } from "@/frontend/components/moppo/row-menu";
import { DiscardDialog, useCopyBill } from "./bill-actions";
import { CancelDialog } from "./CancelDialog";

export function BillRowMenu({ row, canCancel }: { row: PurchaseList["rows"][number]; canCancel: boolean }) {
  const router = useRouter();
  const { copy } = useCopyBill();
  const [discarding, setDiscarding] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const items: RowMenuItem[] =
    row.status === "DRAFT"
      ? [
          { label: "Edit", href: `/purchases/${row.id}/edit` },
          { label: "Discard draft", destructive: true, onSelect: () => setDiscarding(true) },
        ]
      : [{ label: "Copy to new draft", onSelect: () => copy(row.id) }];
  if (row.status === "RECEIVED" && canCancel) items.push({ label: "Cancel bill", destructive: true, onSelect: () => setCancelling(true) });

  return (
    <>
      <RowMenu label={`Actions for bill ${row.billNo} from ${row.supplierName}`} items={items} />
      {row.status === "DRAFT" && (
        <DiscardDialog id={row.id} open={discarding} onOpenChange={setDiscarding} onDiscarded={() => router.refresh()} />
      )}
      {cancelling && <CancelDialog id={row.id} number={row.number!} onClose={() => setCancelling(false)} />}
    </>
  );
}
