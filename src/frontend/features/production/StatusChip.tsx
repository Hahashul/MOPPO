import type { OrderView } from "@/backend/modules/production/schema";
import { Badge } from "@/frontend/components/ui/badge";

const CHIPS: Record<OrderView["status"], [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-foreground"],
  COMPLETED: ["Completed", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};
export function StatusChip({ status }: { status: OrderView["status"] }) {
  const [label, tone] = CHIPS[status];
  return <Badge className={tone}>{label}</Badge>;
}
