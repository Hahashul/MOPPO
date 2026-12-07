"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PurchaseList } from "@/backend/modules/purchases/schema";
import { RowMenu, type RowMenuItem } from "@/frontend/components/moppo/row-menu";
import { DiscardDialog, useCopyBill } from "./bill-actions";

export function BillRowMenu({ row }: { row: PurchaseList["rows"][number] }) {
  const router = useRouter();
  const { copy } = useCopyBill();
  const [discarding, setDiscarding] = useState(false);

  const items: RowMenuItem[] =
    row.status === "DRAFT"
      ? [
          { label: "Edit", href: `/purchases/${row.id}/edit` },
          { label: "Discard draft", destructive: true, onSelect: () => setDiscarding(true) },
        ]
      : [{ label: "Copy to new draft", onSelect: () => copy(row.id) }];

  return (
    <>
      <RowMenu label={`Actions for bill ${row.billNo} from ${row.supplierName}`} items={items} />
      {row.status === "DRAFT" && (
        <DiscardDialog id={row.id} open={discarding} onOpenChange={setDiscarding} onDiscarded={() => router.refresh()} />
      )}
    </>
  );
}
