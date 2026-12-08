"use client";

import { useEffect, useState } from "react";
import { savePurchaseDraftAction } from "@/backend/modules/purchases/actions";
import type { DraftPreview, PurchaseError, SaveDraftInput } from "@/backend/modules/purchases/schema";
import { NO_BILL_GST } from "./draft";

type Result = {
  key: string;
  sentKeys: string[];
  preview: DraftPreview | null;
  error: PurchaseError | null;
  failed: boolean;
};

// A refused preview is asked again without the refused value, so the rest still shows. Without the
// lines there are no totals, but the supply type stays right.
function without(field: string): Partial<SaveDraftInput> | null {
  if (field === "billNo") return { billNo: "" };
  if (field === "printedTotal") return { printedTotal: "" };
  if (/^bill(Cgst|Sgst|Igst)$/.test(field)) return NO_BILL_GST;
  return field.startsWith("lines") ? { lines: [], printedTotal: "", ...NO_BILL_GST } : null;
}

/** Live totals: the dry run of Save, 400 ms after the last change. null input: nothing to ask yet. */
export function usePreview(input: SaveDraftInput | null, sentKeys: string[]) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = input && JSON.stringify([input, sentKeys, attempt]);

  useEffect(() => {
    if (!key || !input) return;
    let stale = false;
    const t = setTimeout(async () => {
      let next: Result = { key, sentKeys, preview: null, error: null, failed: false };
      try {
        let res = await savePurchaseDraftAction(input);
        if (!res.ok) {
          next.error = res.error;
          const patch = without(res.error.field ?? "");
          if (patch) res = await savePurchaseDraftAction({ ...input, ...patch });
        }
        if (res.ok) next.preview = res.data.preview;
        else if (res.error.code === "RETRY") next.failed = true;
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
