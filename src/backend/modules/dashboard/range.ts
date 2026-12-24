// Dates and comparisons of the dashboard (docs/T13_DASHBOARD_SPEC.md sections 5 and 14). Pure.
import { Prisma } from "@prisma/client";
import type { Change, DashboardQuery, Dates, RangeKey } from "./schema";

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(Date.parse(d) + n * DAY);
export const daysFrom = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const isDate = (s?: string): s is string => !!s && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && iso(Date.parse(s)) === s;

/** The range from the address and the period it is compared with. Bad dates fall back to this month. */
export function dashboardRange(q: DashboardQuery, today: string): { range: Dates & { key: RangeKey }; previous: Dates } {
  const [y, m, d] = today.split("-").map(Number);
  const at = (year: number, month: number, day: number) => iso(Date.UTC(year, month - 1, day));
  const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
  const custom = isDate(q.from) && isDate(q.to) && q.from <= q.to && daysFrom(q.from, q.to) <= 731;
  const key: RangeKey = custom ? "custom" : q.range === "today" || q.range === "last-month" || q.range === "year" ? q.range : "month";
  const fy = m >= 4 ? y : y - 1;
  const span = custom ? { from: q.from!, to: q.to! }
    : key === "today" ? { from: today, to: today }
    : key === "last-month" ? { from: at(y, m - 1, 1), to: at(y, m, 0) }
    : key === "year" ? { from: at(fy, 4, 1), to: today }
    : { from: at(y, m, 1), to: today };
  const length = daysFrom(span.from, span.to) + 1;
  const previous = key === "month" ? { from: at(y, m - 1, 1), to: at(y, m - 1, Math.min(d, lastDay(y, m - 1))) }
    : key === "last-month" ? { from: at(y, m - 2, 1), to: at(y, m - 1, 0) }
    : key === "year" ? { from: at(fy - 1, 4, 1), to: at(y - 1, m, Math.min(d, lastDay(y - 1, m))) }
    : { from: addDays(span.from, -length), to: addDays(span.from, -1) };
  return { range: { ...span, key }, previous };
}

/** The days (14 at least) or, over 31 days, the months that a chart or trend line shows. */
export function chartDates({ from, to }: Dates): { dates: string[]; monthly: boolean; last14: boolean } {
  const days = daysFrom(from, to) + 1;
  if (days > 31) {
    const months = new Set<string>();
    for (let i = 0; i < days; i++) months.add(addDays(from, i).slice(0, 7));
    return { dates: [...months], monthly: true, last14: false };
  }
  const n = days < 7 ? 14 : days;
  return { dates: Array.from({ length: n }, (_, i) => addDays(to, i - n + 1)), monthly: false, last14: days < 7 };
}

/** Against the period before. `asAmount`: a profit, where a loss on either side shows the difference in money. */
export function changeOf(now: Prisma.Decimal, before: Prisma.Decimal, asAmount = false): Change {
  if (before.isZero()) return { kind: "none" };
  const diff = now.minus(before);
  const percent = diff.abs().div(before.abs()).times(100);
  if (percent.lt(1)) return { kind: "same" };
  const kind = diff.isNegative() ? "less" : "more";
  if (asAmount && (now.isNegative() || before.isNegative())) return { kind, amount: diff.abs().toFixed(2) };
  if (now.gt(before.times(10)) && !before.isNegative()) return { kind: "over-ten-times" };
  return { kind, percent: Math.round(percent.toNumber()) };
}
