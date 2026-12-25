"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SaleRow } from "@/backend/modules/sales/schema";
import { RowMenu, type RowMenuItem } from "@/frontend/components/moppo/row-menu";
import { CancelDialog } from "./CancelDialog";
import { DiscardDialog } from "./sale-actions";

export function SaleRowMenu({ row, canCorrect }: { row: SaleRow; canCorrect: boolean }) {
  const router = useRouter();
  const [discarding, setDiscarding] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const items: RowMenuItem[] = [{ label: "Open", href: `/sales/${row.id}` }];
  if (row.status === "DRAFT") {
    items.push({ label: "Edit draft", href: `/sales/${row.id}/edit` }, { label: "Discard draft", destructive: true, onSelect: () => setDiscarding(true) });
  }
  if (row.status === "ISSUED" && row.can.amend) items.push({ label: "Edit invoice", href: `/sales/${row.id}/edit` });
  if (row.status !== "DRAFT" && row.number) items.push({ label: "Print", href: `/sales/${row.id}/print` });
  if (row.status === "ISSUED" && canCorrect) items.push({ label: "Return or correct", href: `/sales/${row.id}/return` });
  if (row.status === "ISSUED" && row.can.cancel) items.push({ label: "Cancel invoice", destructive: true, onSelect: () => setCancelling(true) });

  return (
    <>
      <RowMenu label={`Actions for ${row.number ?? "draft"} to ${row.buyerName}`} items={items} />
      {row.status === "DRAFT" && <DiscardDialog id={row.id} open={discarding} onOpenChange={setDiscarding} onDiscarded={() => router.refresh()} />}
      {cancelling && <CancelDialog id={row.id} number={row.number!} onClose={() => setCancelling(false)} />}
    </>
  );
}
