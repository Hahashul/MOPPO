import { money } from "./format";

// Chart numbers: the bar heights are numbers, every label and tooltip is formatted here. Pure, so the server can use it too.

/** 1234.5 as "₹1,234.50" in Indian grouping. */
export const fullMoney = (n: number) => `₹${money(n.toFixed(2))}`;

/** Axis ticks in lakhs and crores: ₹1 L, ₹10 L, ₹1 Cr. */
export function axisMoney(n: number): string {
  const short = (x: number) => String(Math.round(x * 10) / 10);
  if (n >= 1e7) return `₹${short(n / 1e7)} Cr`;
  if (n >= 1e5) return `₹${short(n / 1e5)} L`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export const fullCount = (n: number) => n.toLocaleString("en-IN");
export const fullQty = (n: number, unit?: string) => `${n.toLocaleString("en-IN", { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ""}`;
