import type { PaymentView } from "@/backend/modules/payments/schema";
import { Badge } from "@/frontend/components/ui/badge";

export function StatusChip({ status }: { status: PaymentView["status"] }) {
  return status === "CANCELLED" ? <Badge className="text-muted-foreground">Cancelled</Badge> : <Badge className="text-success">Active</Badge>;
}
