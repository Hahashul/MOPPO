"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/frontend/components/ui/button";
import { setContactActiveAction } from "@/backend/modules/contacts/actions";

export function ContactArchiveButton({
  id,
  isActive,
}: {
  id: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      const res = await setContactActiveAction(id, !isActive);
      if ("errors" in res) {
        toast.error(res.errors[0]);
        return;
      }
      toast.success(isActive ? "Contact archived." : "Contact restored.");
      router.refresh();
    });
  }

  return (
    <Button
      variant={isActive ? "destructive" : "outline"}
      onClick={toggle}
      disabled={pending}
      className="w-full sm:w-auto"
    >
      {pending ? "Saving." : isActive ? "Archive contact" : "Restore contact"}
    </Button>
  );
}
