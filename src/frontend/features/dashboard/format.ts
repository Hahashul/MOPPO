// Display only: words and layout of figures the server worked out.
import type { CardId, Change, Dates } from "@/backend/modules/dashboard/schema";
import { dateText, money } from "@/frontend/features/reports/format";

/** "420000.00" as "₹4,20,000.00". */
export const rupees = (text: string) => money(text).replace(/^(−?)/, "$1₹");

/** The short figure on a card: whole rupees, or crores from 1 crore. The number is for NumberFlow. */
export function figureParts(text: string): { value: number; suffix: string; digits: number } {
  const n = Number(text);
  return Math.abs(n) >= 1e7 ? { value: n / 1e7, suffix: " Cr", digits: 2 } : { value: Math.round(n), suffix: "", digits: 0 };
}

export const wholeRupees = (text: string) => {
  const { value, suffix, digits } = figureParts(text);
  return `${value.toLocaleString("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits })}${suffix}`;
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

export function changeText(c: Change, range: string): { text: string; tone: "up" | "down" | "flat" } {
  const before = range === "today" ? "yesterday" : range === "month" ? "the same days last month" : "the period before";
  if (c.kind === "none") return { text: "Nothing in the period before", tone: "flat" };
  if (c.kind === "same") return { text: `About the same as ${before}`, tone: "flat" };
  if (c.kind === "over-ten-times") return { text: `↑ More than 10 times as much as ${before}`, tone: "up" };
  const by = c.amount ? wholeRupees(c.amount) : `${c.percent}%`;
  return c.kind === "more" ? { text: `↑ ${by} more than ${before}`, tone: "up" } : { text: `↓ ${by} less than ${before}`, tone: "down" };
}

export const MEANING: Record<CardId, string> = {
  overdue: "Money customers should have paid you by now",
  sales: "What you billed, with GST",
  collected: "Money customers paid you, also for older invoices",
  "gross-profit": "What is left of sales after the cost of the goods",
  "bills-to-pay": "Supplier bills that are late or due in the next 7 days",
  "draft-invoices": "Saved, but not yet issued",
  "my-invoices": "Invoices you made and issued",
  "my-drafts": "Your invoices that are not issued yet",
  "orders-to-finish": "Production that is not completed yet",
  "sales-collections": "What you billed next to what came in",
  "my-recent": "The last 8 you made",
  "top-customers": "Who bought the most",
  "low-stock": "Items to buy or make soon",
  "receive-pay": "",
  "stock-value": "What the goods in your store are worth at cost",
  chase: "Customers to call first",
};

export const HINTS: Partial<Record<CardId, [term: string, text: string][]>> = {
  sales: [["GST", "Tax you add to the bill and pay to the government."]],
  "gross-profit": [
    ["Gross profit", "Sales before GST, minus what the goods cost you. Rent and salaries are not taken off."],
    ["Margin", "Gross profit as a share of sales. 20% means ₹20 kept from every ₹100."],
  ],
  "stock-value": [["Stock value", "Quantity in stock times what each item costs today."]],
  "low-stock": [["Reorder level", "When stock falls to this number, it is time to get more."]],
  "draft-invoices": [["Issued", "The invoice is final and has its number."]],
  "my-drafts": [["Issued", "The invoice is final and has its number."]],
};

/** Where a card opens. */
export function cardHref(id: CardId, { from, to }: Dates): string {
  const dates = `from=${from}&to=${to}`;
  const links: Record<CardId, string> = {
    overdue: "/sales?due=overdue",
    sales: `/reports/sales-register?${dates}`,
    collected: `/payments?${dates}`,
    "gross-profit": `/reports/sales-register?${dates}`,
    "bills-to-pay": "/purchases?due=week",
    "draft-invoices": "/sales?status=DRAFT",
    "my-invoices": `/sales?mine=1&status=ISSUED&${dates}`,
    "my-drafts": "/sales?mine=1&status=DRAFT",
    "orders-to-finish": "/production/orders?status=DRAFT",
    "sales-collections": `/reports/sales-register?${dates}`,
    "my-recent": "/sales?mine=1",
    "top-customers": `/reports/sales-register?${dates}`,
    "low-stock": "/reports/stock?tab=low",
    "receive-pay": "/reports/receivables",
    "stock-value": "/reports/stock?tab=valuation",
    chase: "/sales?due=overdue",
  };
  return links[id];
}

/** A point that is the current month, in India: its total is only "so far". */
export const isThisMonth = (d: string) => d.length === 7 && new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).startsWith(d);

/** Axis and tooltip label: "24 Dec", or "Dec 2026" for a month. */
export const pointLabel = (d: string) => (d.length === 7 ? dateText(`${d}-01`).slice(2) : dateText(d).slice(0, -5));
