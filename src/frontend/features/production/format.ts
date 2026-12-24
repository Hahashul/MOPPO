/** "2.500" → "2.5", "100.000" → "100": text only, no arithmetic. */
export const qty = (v: string) => (v.includes(".") ? v.replace(/\.?0+$/, "") : v);

export const LINK = "inline-block py-0.5 text-primary underline-offset-4 hover:underline";
