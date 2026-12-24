// SAMPLE DATA, NOT REAL. Stands in for getDashboard() until the backend has it; then delete
// this file and call the action from app/(app)/dashboard/page.tsx. Only the role's cards are built,
// so staff are never handed company totals, costs or margin.
import type { Role } from "@prisma/client";
import { cardsFor } from "@/backend/modules/dashboard/cards";
import type { CardData, CardId, Dashboard, DashboardCard, DashboardQuery, DashboardView, Dates, HeadlinePart, RangeKey } from "@/backend/modules/dashboard/schema";

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const isDate = (s?: string): s is string => !!s && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && iso(Date.parse(s)) === s;

export function sampleRange(q: DashboardQuery, today: string): { range: Dates & { key: RangeKey }; previous: Dates } {
  const [y, m, d] = today.split("-").map(Number);
  const at = (year: number, month: number, day: number) => iso(Date.UTC(year, month - 1, day));
  const custom = isDate(q.from) && isDate(q.to) && q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) <= 731 * DAY;
  const key: RangeKey = custom ? "custom" : q.range === "today" || q.range === "last-month" || q.range === "year" ? q.range : "month";
  const fy = m >= 4 ? y : y - 1;
  const span = custom ? { from: q.from!, to: q.to! }
    : key === "today" ? { from: today, to: today }
    : key === "last-month" ? { from: at(y, m - 1, 1), to: at(y, m, 0) }
    : key === "year" ? { from: at(fy, 4, 1), to: today }
    : { from: at(y, m, 1), to: today };
  const length = Date.parse(span.to) - Date.parse(span.from) + DAY;
  const previous = key === "month" ? { from: at(y, m - 1, 1), to: at(y, m - 1, Math.min(d, new Date(Date.UTC(y, m - 1, 0)).getUTCDate())) }
    : { from: iso(Date.parse(span.from) - length), to: iso(Date.parse(span.from) - DAY) };
  return { range: { ...span, key }, previous };
}

/** One point a day (14 at least), or one a month for ranges over 31 days. */
function dates({ from, to }: Dates): { dates: string[]; last14: boolean } {
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  if (days > 31) {
    const months = new Set<string>();
    for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) months.add(iso(t).slice(0, 7));
    return { dates: [...months], last14: false };
  }
  const n = days < 7 ? 14 : days;
  return { dates: Array.from({ length: n }, (_, i) => iso(Date.parse(to) - (n - 1 - i) * DAY)), last14: days < 7 };
}

export function sampleDashboard(role: Role, view: DashboardView, q: DashboardQuery, today: string, isNew = false): Dashboard {
  const { range, previous } = sampleRange(q, today);
  const { dates: at, last14 } = dates(range);
  const wave = (i: number, base: number) => String(base + ((i * 37) % 11) * (base / 6)) ;
  const zero = isNew;
  const n = (x: number) => (zero ? 0 : x);
  const amt = (x: string) => (zero ? "0.00" : x);
  const list = <T,>(rows: T[]) => (zero ? [] : rows);
  const trend = (base: number) => ({ points: at.map((date, i) => ({ date, value: amt(wave(i, base)) })), last14 });
  const data: CardData = {
    overdue: { amount: amt("86500.00"), count: n(6), oldestDays: n(42) },
    sales: { total: amt("420000.00"), change: { kind: "more", percent: 12 }, ...trend(14000) },
    collected: { total: amt("315500.00"), change: { kind: "less", percent: 8 }, ...trend(10500) },
    "gross-profit": { amount: zero ? null : "98200.00", marginPercent: 23, covered: 31, invoices: 34, change: { kind: "same" } },
    "bills-to-pay": { amount: amt("54200.00"), count: n(3), late: n(1) },
    "draft-invoices": { count: n(2), anyInvoices: !zero },
    "my-invoices": { count: n(12), total: amt("96400.00"), change: { kind: "more", percent: 5 }, ...trend(3200) },
    "my-drafts": { count: n(2), anyInvoices: !zero },
    "orders-to-finish": { count: n(3) },
    "sales-collections": { sales: amt("420000.00"), collected: amt("315500.00"), last14, points: list(at.map((date, i) => ({ date, sales: wave(i, 14000), collected: wave(i + 4, 10500) }))) },
    "my-recent": { rows: list([1, 2, 3].map((i) => ({ invoiceId: `sample-${i}`, number: i === 1 ? null : `SAMPLE-${i}`, customer: `Sample customer ${i}`, date: today, total: `${i * 4200}.00`, status: i === 1 ? ("DRAFT" as const) : ("ISSUED" as const) }))) },
    "top-customers": { rows: list([120000, 86000, 54000, 31000, 18000].map((v, i) => ({ contactId: `sample-${i}`, name: `Sample customer ${i + 1}`, amount: `${v}.00` }))) },
    "low-stock": { count: n(4), anyReorderLevel: true, rows: list([1, 2, 3, 4].map((i) => ({ itemId: `sample-${i}`, name: `Sample item ${i}`, onHand: String(i), reorderLevel: "10", unit: "pcs" }))) },
    "receive-pay": { receive: amt("182000.00"), pay: amt("97400.00") },
    "stock-value": { total: amt("640000.00"), noCostCount: n(4), types: list([["raw", "Raw material", "390000.00"], ["finished", "Finished goods", "250000.00"]].map(([kindId, name, amount]) => ({ kindId, name, amount }))) },
    chase: { rows: list([42, 30, 18, 9, 3].map((daysLate, i) => ({ invoiceId: `sample-${i}`, customer: `Sample customer ${i + 1}`, number: `SAMPLE-${i + 1}`, daysLate, amountDue: `${(5 - i) * 7300}.00` }))) },
  };
  const cards = cardsFor(role, view).map((c) => ({ id: c.id, ok: true, data: data[c.id as CardId] }) as DashboardCard);

  const word = { today: "Today", month: "This month", "last-month": "Last month", year: "This year", custom: "In these dates" }[range.key];
  const overdue: HeadlinePart[] = [{ text: "₹86,500", href: "/sales?due=overdue", warn: "overdue" }, { text: " is overdue" }];
  const low: HeadlinePart = { text: "4 items are low on stock", href: "/reports/stock?tab=low", warn: "stock" };
  const headline: HeadlinePart[] = isNew ? [{ text: "Nothing here yet. Start with the steps below." }]
    : role === "STAFF" ? [{ text: `${word} you made 12 invoices. 2 drafts are waiting and ` }, low, { text: "." }]
    : role === "OWNER" && view === "money" ? [{ text: `${word} you sold ` }, { text: "₹4,20,000", href: "/reports/sales-register" }, { text: " and collected " }, { text: "₹3,15,500", href: "/payments" }, { text: ". " }, ...overdue, { text: " and " }, low, { text: "." }]
    : [...overdue, { text: ", 3 bills are due this week and " }, low, { text: "." }];

  return { role, view, range, previous, headline, isNew, cards };
}
