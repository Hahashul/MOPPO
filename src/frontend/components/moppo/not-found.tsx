import Link from "next/link";
import { SearchXIcon } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";

export function NotFound() {
  return (
    <EmptyState
      icon={SearchXIcon}
      title="Page not found."
      description="The address is wrong, or the record was deleted."
      action={
        <Button variant="outline" nativeButton={false} render={<Link href="/dashboard" />}>
          Back to Dashboard
        </Button>
      }
    />
  );
}
