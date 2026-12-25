import type { ChallanStatus } from "@/backend/modules/challans/schema";
import { Badge } from "@/frontend/components/ui/badge";

const WORDS: Record<ChallanStatus, [label: string, tone: string]> = {
  OPEN: ["Open", "text-foreground"],
  RETURNED: ["Returned", "text-success"],
  INVOICED: ["Invoiced", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};

export function ChallanStatusBadge({ status }: { status: ChallanStatus }) {
  return <Badge className={WORDS[status][1]}>{WORDS[status][0]}</Badge>;
}
