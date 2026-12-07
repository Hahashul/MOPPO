import type { PurchaseView } from "@/backend/modules/purchases/schema";
import { Badge } from "@/frontend/components/ui/badge";

const CHIPS: Record<PurchaseView["status"], [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-foreground"],
  RECEIVED: ["Received", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};

export function StatusChip({ status }: { status: PurchaseView["status"] }) {
  const [label, tone] = CHIPS[status];
  return <Badge className={tone}>{label}</Badge>;
}
