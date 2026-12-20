"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/frontend/components/ui/button";

export function TryAgain() {
  const router = useRouter();
  return (
    <Button variant="outline" onClick={() => router.refresh()}>
      Try again
    </Button>
  );
}
