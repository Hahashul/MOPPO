"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { logoutAction } from "@/backend/modules/auth/actions";
import { restoreCompanyAction } from "@/backend/modules/company/actions";
import { Button } from "@/frontend/components/ui/button";

export function RestoreCompany() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function restore() {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await restoreCompanyAction();
        if (res.ok) return router.push("/dashboard");
        setError(res.error.message);
      } catch {
        setError("Couldn't restore. Check your connection and try again.");
      }
      sending.current = false;
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="h-10 w-full" onClick={restore} disabled={pending}>
        {pending ? "Restoring…" : "Restore company"}
      </Button>
      <form action={logoutAction}>
        <Button type="submit" variant="outline" className="h-10 w-full" disabled={pending}>
          Sign out
        </Button>
      </form>
    </div>
  );
}
