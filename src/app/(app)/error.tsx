"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { TriangleAlertIcon } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <EmptyState
      icon={TriangleAlertIcon}
      title="Something went wrong loading this page."
      action={
        <div className="flex flex-wrap justify-center gap-3">
          <Button
            disabled={pending}
            // The error came from the server: fetch the page again, then re-render it.
            onClick={() =>
              startTransition(() => {
                router.refresh();
                reset();
              })
            }
          >
            {pending ? "Trying again…" : "Try again"}
          </Button>
          <Button variant="outline" nativeButton={false} render={<Link href="/dashboard" />}>
            Go to Dashboard
          </Button>
        </div>
      }
    />
  );
}
