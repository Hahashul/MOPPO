import type { OrderView } from "@/backend/modules/production/schema";
import { Badge } from "@/frontend/components/ui/badge";

const CHIPS: Record<OrderView["status"], [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-foreground"],
  PART_DONE: ["Part done", "text-foreground"],
  COMPLETED: ["Completed", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};
/** A cancelled order with no number is a discarded draft. */
export function StatusChip({ status, discarded }: { status: OrderView["status"]; discarded?: boolean }) {
  const [label, tone] = discarded ? ["Discarded", CHIPS.CANCELLED[1]] : CHIPS[status];
  return <Badge className={tone}>{label}</Badge>;
}
