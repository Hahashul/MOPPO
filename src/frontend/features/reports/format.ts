// Display only: every number comes from the reports service as exact decimal text.
// Money is grouped the Indian way (12,34,567.00) with no rupee sign; the header says (₹).

/** "1234567.5" or "-1200.00" as "12,34,567.50" / "−1,200.00". The text is cut up, never added. */
export function money(text: string): string {
  const negative = text.startsWith("-");
  const [whole, frac = ""] = (negative ? text.slice(1) : text).split(".");
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  const grouped = rest ? `${rest},${last3}` : last3;
  return `${negative ? "−" : ""}${grouped}.${frac.padEnd(2, "0").slice(0, 2)}`;
}

export const isZero = (text: string) => /^-?0*(\.0*)?$/.test(text);

/** Money, or "" (shown as a dash) when there is none. */
export const moneyOrDash = (text: string) => (isZero(text) ? "" : money(text));

/** "12.500" as "12.5", "120.000" as "120", with the unit after it. */
export function qty(text: string, unit?: string): string {
  const trimmed = text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
  const shown = (trimmed.startsWith("-") ? `−${trimmed.slice(1)}` : trimmed) || "0";
  return unit ? `${shown} ${unit}` : shown;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-19" as "19 Dec 2026". */
export const dateText = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** "2026-04" as "Apr 2026". */
export const monthText = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** First and last day of "2026-04", for the register links. */
export function monthDates(m: string) {
  const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, "0")}` };
}
