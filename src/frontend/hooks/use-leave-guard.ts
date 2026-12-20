"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/** While a save is running, leaving the page would cancel it: ask the browser first, and hold back in-app links. */
export function useLeaveGuard(saving: boolean) {
  useEffect(() => {
    if (!saving) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    const hold = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("a[href]")) return;
      e.preventDefault();
      e.stopPropagation();
      toast.info("Saving. Please wait a moment.", { id: "leave-guard" });
    };
    window.addEventListener("beforeunload", ask);
    document.addEventListener("click", hold, true);
    return () => {
      window.removeEventListener("beforeunload", ask);
      document.removeEventListener("click", hold, true);
    };
  }, [saving]);
}
