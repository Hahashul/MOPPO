import type { SaleView } from "@/backend/modules/sales/schema";
import { Badge } from "@/frontend/components/ui/badge";

const CHIPS: Record<SaleView["status"], [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-foreground"],
  ISSUED: ["Issued", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};

/** A cancelled invoice with no number is a discarded draft. */
export function StatusChip({ status, discarded }: { status: SaleView["status"]; discarded?: boolean }) {
  const [label, tone] = discarded ? ["Discarded", CHIPS.CANCELLED[1]] : CHIPS[status];
  return <Badge className={tone}>{label}</Badge>;
}
