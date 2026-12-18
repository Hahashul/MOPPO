import type { SaleView } from "@/backend/modules/sales/schema";
import { Badge } from "@/frontend/components/ui/badge";

const CHIPS: Record<SaleView["status"], [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-foreground"],
  ISSUED: ["Issued", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};

export function StatusChip({ status }: { status: SaleView["status"] }) {
  const [label, tone] = CHIPS[status];
  return <Badge className={tone}>{label}</Badge>;
}
