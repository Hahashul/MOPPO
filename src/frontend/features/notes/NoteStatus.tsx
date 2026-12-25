import { Badge } from "@/frontend/components/ui/badge";

export function NoteStatus({ status }: { status: "ACTIVE" | "CANCELLED" }) {
  return <Badge className={status === "ACTIVE" ? "text-foreground" : "text-muted-foreground"}>{status === "ACTIVE" ? "Active" : "Cancelled"}</Badge>;
}
