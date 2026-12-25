import type { QuotationStatus } from "@/backend/modules/quotations/schema";
import { Badge } from "@/frontend/components/ui/badge";

const WORDS: Record<QuotationStatus, [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-muted-foreground"],
  SENT: ["Sent", "text-foreground"],
  ACCEPTED: ["Accepted", "text-success"],
  LOST: ["Lost", "text-muted-foreground"],
};

export function QuotationStatusBadge({ status, expired }: { status: QuotationStatus; expired: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge className={WORDS[status][1]}>{WORDS[status][0]}</Badge>
      {expired && <Badge className="text-destructive">Expired</Badge>}
    </span>
  );
}
