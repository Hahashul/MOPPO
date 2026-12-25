// T13 dashboard contract (docs/T13_DASHBOARD_SPEC.md). Types only.
// Money and quantities are decimal text, as in reports. Percentages, comparisons and
// "days late" are worked out on the server: the screen never adds anything up.
import type { Role } from "@prisma/client";

export type CardId =
  | "overdue" | "sales" | "collected" | "gross-profit" | "bills-to-pay" | "draft-invoices"
  | "my-invoices" | "my-drafts" | "orders-to-finish" | "sales-collections" | "my-recent"
  | "top-customers" | "low-stock" | "receive-pay" | "stock-value" | "chase";

export type CardPlace = "figure" | "main" | "side" | "lower";
export type CardDef = { id: CardId; title: string; place: CardPlace; roles: Role[] };

export type RangeKey = "today" | "month" | "last-month" | "year" | "custom";
export type DashboardView = "money" | "work";
export type DashboardQuery = { range?: string; from?: string; to?: string; view?: string };
export type Dates = { from: string; to: string }; // YYYY-MM-DD, India

/** Against the period before. percent is whole and never negative; amount replaces it where either profit is a loss. */
export type Change = { kind: "more" | "less" | "same" | "none" | "over-ten-times"; percent?: number; amount?: string };
export type Point = { date: string; value: string }; // YYYY-MM-DD, or YYYY-MM for ranges over 31 days
export type Trend = { points: Point[]; last14: boolean };

export type CardData = {
  overdue: { amount: string; count: number; oldestDays: number; oldBalances: number }; // oldBalances: how many of count are old balances
  sales: { total: string; change: Change } & Trend;
  collected: { total: string; change: Change } & Trend;
  /** amount null: no invoice in the range has a cost yet. points: the Sales trend's buckets, value null (not zero) for one with no invoice that has a cost. */
  "gross-profit": { amount: string | null; marginPercent: number; covered: number; invoices: number; change: Change; points: { date: string; value: string | null }[]; last14: boolean };
  "bills-to-pay": { amount: string; count: number; late: number; oldBalances: number };
  "draft-invoices": { count: number; anyInvoices: boolean };
  "my-invoices": { count: number; total: string; change: Change } & Trend;
  "my-drafts": { count: number; anyInvoices: boolean };
  "orders-to-finish": { count: number };
  "sales-collections": { sales: string; collected: string; points: { date: string; sales: string; collected: string }[]; last14: boolean };
  "my-recent": { rows: { invoiceId: string; number: string | null; customer: string; date: string; total: string; status: "DRAFT" | "ISSUED" | "CANCELLED" }[] };
  "top-customers": { rows: { contactId: string; name: string; amount: string }[] };
  "low-stock": { count: number; anyReorderLevel: boolean; rows: { itemId: string; name: string; onHand: string; reorderLevel: string; unit: string }[] };
  "receive-pay": { receive: string; pay: string };
  "stock-value": { total: string; noCostCount: number; types: { kindId: string; name: string; amount: string }[] };
  chase: { rows: { invoiceId: string; openingDue: boolean; contactId: string; customer: string; number: string; daysLate: number; amountDue: string }[] };
};

/** ok: false carries no figures. A card the person may not see is absent altogether. */
export type DashboardCard = { [K in CardId]: { id: K; ok: true; data: CardData[K] } | { id: K; ok: false } }[CardId];

export type HeadlinePart = { text: string; href?: string; warn?: "overdue" | "stock" };

export type Dashboard = {
  role: Role;
  view: DashboardView;
  range: Dates & { key: RangeKey };
  previous: Dates;
  headline: HeadlinePart[]; // the sentence in pieces, for this role only
  isNew: boolean; // no invoice yet: show "Start here"
  cards: DashboardCard[]; // in the order of CARDS
};
