import type { PurchaseView } from "@/backend/modules/purchases/schema";
import { Badge } from "@/frontend/components/ui/badge";

const CHIPS: Record<PurchaseView["status"], [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-foreground"],
  RECEIVED: ["Received", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};

/** A cancelled bill with no number is a discarded draft. */
export function StatusChip({ status, discarded }: { status: PurchaseView["status"]; discarded?: boolean }) {
  const [label, tone] = discarded ? ["Discarded", CHIPS.CANCELLED[1]] : CHIPS[status];
  return <Badge className={tone}>{label}</Badge>;
}
