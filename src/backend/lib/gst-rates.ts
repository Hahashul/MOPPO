// The GST rates a document line or an item may carry (percent). No imports, so screens can use it.

/** 12 and 28 mostly ended on 22 Sep 2025; they stay valid for old papers. */
export const GST_SLABS = ["0", "0.25", "3", "5", "12", "18", "28", "40"] as const;
export const SLAB_MESSAGE = "GST must be one of 0, 0.25, 3, 5, 12, 18, 28 or 40.";

export const isSlab = (rate: string | number) => GST_SLABS.some((s) => Number(s) === Number(rate));

/** A sentence to show beside an old rate on a document dated 22 Sep 2025 or later (YYYY-MM-DD), else null. */
export const oldRateWarning = (rate: string, date: string): string | null =>
  date >= "2025-09-22" && (Number(rate) === 12 || Number(rate) === 28)
    ? `GST ${Number(rate)}% mostly ended on 22 Sep 2025. Check the rate.`
    : null;
