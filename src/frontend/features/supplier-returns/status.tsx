import { Badge } from "@/frontend/components/ui/badge";

/** "Waiting" (for the supplier's credit note) or its number. */
export function CreditNoteState({ waiting, number }: { waiting: boolean; number: string | null }) {
  if (waiting) return <Badge className="border-warning/40 bg-warning/10 text-warning">Waiting</Badge>;
  return <>{number ?? "—"}</>;
}
