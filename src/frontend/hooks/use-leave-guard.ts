"use client";

import { createElement, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";

/**
 * Asks before a form's typing is lost, and holds the page while a save is running.
 * Render `leaveDialog`; send Cancel through `leave(href)`.
 */
export function useLeaveGuard(saving: boolean, dirty = false) {
  const router = useRouter();
  const [to, setTo] = useState<string | null>(null);

  useEffect(() => {
    if (!saving && !dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    const hold = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link) return;
      // A new tab or a download leaves this page where it is.
      if (!saving && (link.target === "_blank" || link.hasAttribute("download") || e.metaKey || e.ctrlKey || e.shiftKey)) return;
      e.preventDefault();
      e.stopPropagation();
      if (saving) toast.info("Saving. Please wait a moment.", { id: "leave-guard" });
      else setTo(link.pathname + link.search + link.hash);
    };
    window.addEventListener("beforeunload", ask);
    document.addEventListener("click", hold, true);
    return () => {
      window.removeEventListener("beforeunload", ask);
      document.removeEventListener("click", hold, true);
    };
  }, [saving, dirty]);

  const leave = (href: string) => (dirty ? setTo(href) : router.push(href));

  const leaveDialog = createElement(ConfirmDialog, {
    open: to !== null,
    onOpenChange: (open: boolean) => !open && setTo(null),
    title: "Leave without saving?",
    description: "What you typed will be lost.",
    cancelLabel: "Stay",
    confirmLabel: "Leave",
    onConfirm: () => {
      setTo(null);
      if (to) router.push(to);
    },
  });

  return { leave, leaveDialog };
}
