"use client";

import { useEffect, useRef, useState } from "react";
import type { PaymentChange, PaymentError } from "@/backend/modules/payments/schema";

export type DryRun = { ok: true; preview: PaymentChange["preview"] } | { ok: false; error: PaymentError };
type Ask = () => Promise<{ ok: true; data: PaymentChange } | { ok: false; error: PaymentError }>;

/** Asks the service "what would this leave?" 400 ms after the inputs stop changing. A null key asks nothing. */
export function useDryRun(key: string | null, ask: Ask) {
  const [answer, setAnswer] = useState<{ key: string; result: DryRun } | null>(null);
  const latest = useRef(ask);
  useEffect(() => {
    latest.current = ask;
  });
  useEffect(() => {
    if (key === null) return;
    let stale = false;
    const t = setTimeout(async () => {
      const res = await latest.current().catch(() => null);
      if (stale) return;
      const result: DryRun = !res
        ? { ok: false, error: { code: "RETRY", message: "Couldn't check. Check your connection and try again." } }
        : res.ok
          ? { ok: true, preview: res.data.preview }
          : { ok: false, error: res.error };
      setAnswer({ key, result });
    }, 400);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [key]);
  const current = key !== null && answer?.key === key ? answer.result : null;
  return { result: current, checking: key !== null && current === null };
}
