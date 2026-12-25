import type { PoStatus } from "@/backend/modules/purchase-orders/schema";
import { Badge } from "@/frontend/components/ui/badge";

const WORDS: Record<PoStatus, [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-muted-foreground"],
  SENT: ["Sent", "text-foreground"],
  CLOSED: ["Closed", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};

export function OrderStatusBadge({ status, late }: { status: PoStatus; late: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge className={WORDS[status][1]}>{WORDS[status][0]}</Badge>
      {late && <Badge className="text-destructive">Late</Badge>}
    </span>
  );
}
