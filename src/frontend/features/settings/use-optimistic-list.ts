"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

type Result = { ok: true } | { error: string };

const OFFLINE = "Not saved. Try again.";

/**
 * A settings list that feels instant: the server rows are copied into local
 * state, re-synced whenever the server sends new rows (router.refresh()).
 */
export function useOptimisticList<T extends { id: string }>(rows: T[]) {
  const router = useRouter();
  const [list, setList] = useState(rows);
  const [seen, setSeen] = useState(rows);
  if (seen !== rows) {
    setSeen(rows);
    setList(rows);
  }
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function fail(message: string) {
    setList(rows);
    setError(message);
    toast.error(message);
  }

  /** Quick change (hide, reorder): show it now, save in the background, undo on failure. */
  function change(apply: (prev: T[]) => T[], save: () => Promise<Result>) {
    setList(apply);
    setError(null);
    save()
      .then((res) => {
        if ("error" in res) fail(res.error);
      })
      .catch(() => fail(OFFLINE));
  }

  /** Slower change (add, edit): wait for the server, then pull the saved rows back. */
  function submit(save: () => Promise<Result>, success: string, onDone?: () => void) {
    startTransition(async () => {
      const res = await save().catch(() => ({ error: OFFLINE }));
      if ("error" in res) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      setError(null);
      toast.success(success);
      onDone?.();
      router.refresh();
    });
  }

  /** Permanent delete after a confirm dialog; resolves true when it worked. */
  async function remove(id: string, save: () => Promise<Result>, success: string) {
    const res = await save().catch(() => ({ error: OFFLINE }));
    if ("error" in res) {
      setError(res.error);
      toast.error(res.error);
      return false;
    }
    setList((prev) => prev.filter((r) => r.id !== id));
    toast.success(success);
    router.refresh();
    return true;
  }

  return { list, error, setError, pending, change, submit, remove };
}
