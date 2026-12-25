"use client";

import { useEffect, useState } from "react";
import type { SaleError } from "@/backend/modules/sales/schema";

type Answer<P, E> = { ok: true; data: P } | { ok: false; error: E };

type Result<P, E> = {
  key: string;
  sentKeys: string[];
  preview: P | null;
  error: E | null;
  failed: boolean;
};

/** Live totals: a dry run 400 ms after the last change. null input: nothing to ask yet. `ask` must be a stable function. */
export function usePreview<I, P, E extends { code: string } = SaleError>(ask: (input: I) => Promise<Answer<P, E>>, input: I | null, sentKeys: string[]) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result<P, E> | null>(null);
  const key = input && JSON.stringify([input, sentKeys, attempt]);

  useEffect(() => {
    if (!key || !input) return;
    let stale = false;
    const t = setTimeout(async () => {
      let next: Result<P, E> = { key, sentKeys, preview: null, error: null, failed: false };
      try {
        const res = await ask(input);
        if (res.ok) next.preview = res.data;
        else {
          next.error = res.error;
          next.failed = res.error.code === "RETRY";
        }
      } catch {
        next = { ...next, failed: true };
      }
      if (!stale) setResult(next);
    }, 400);
    return () => {
      stale = true;
      clearTimeout(t);
    };
    // `key` is the input and the line keys as sent; the objects themselves are new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return {
    /** The latest answer, kept (dimmed) while a newer one is on its way. */
    result: input ? result : null,
    calculating: key !== null && result?.key !== key,
    retry: () => setAttempt((a) => a + 1),
  };
}
