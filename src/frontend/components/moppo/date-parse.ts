// Reads a typed date, day first. Pure, so the date box stays a text box with rules.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const HELP = "Type a date like 5/12 or 5/12/2026.";

export type ParsedDate = { iso: string } | { error: string };
type Limits = { today: string; min?: string; max?: string };

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** "5 Dec 2026", the box at rest. Anything that isn't a date is shown as it is. */
export const prettyDate = (v: string) => {
  if (!isIsoDate(v)) return v;
  const [y, m, d] = v.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]?.slice(0, 3)} ${y}`;
};
/** "05/12/2026", the box while typing. */
export const slashDate = (v: string) => (isIsoDate(v) ? v.split("-").reverse().join("/") : v);

export function parseDate(text: string, { today, min, max }: Limits): ParsedDate {
  const t = text.trim();
  let day: number;
  let month: number;
  let year: string | undefined;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) {
    [year, month, day] = [m[1], Number(m[2]), Number(m[3])];
  } else if ((m = /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(t))) {
    [day, month, year] = [Number(m[1]), Number(m[2]), m[3]];
  } else if ((m = /^(\d{1,2})([/. -])(\d{1,2})(?:\2(\d{2}|\d{4}))?$/.exec(t))) {
    [day, month, year] = [Number(m[1]), Number(m[3]), m[4]];
  } else if ((m = /^(\d{1,2})[ -]?([a-z]{3,})(?:[ ,-]+(\d{2}|\d{4}))?$/i.exec(t))) {
    const name = m[2].toLowerCase();
    [day, month, year] = [Number(m[1]), MONTHS.findIndex((n) => n.toLowerCase().startsWith(name)) + 1, m[3]];
    if (!month) return { error: HELP };
  } else {
    return { error: HELP };
  }

  if (month > 12) return { error: `There is no month ${month}. Type the day first.` };
  if (month < 1 || day < 1 || day > 31) return { error: HELP };

  if (year === undefined) {
    if (month === 2 && day === 29) return { error: "Add the year for 29 February." };
    // 2024 is a leap year, so this is the most days the month can have.
    if (day > daysIn(2024, month)) return { error: `${MONTHS[month - 1]} has ${daysIn(2024, month)} days.` };
    // The year nearest to today, among those the box allows.
    const now = Number(today.slice(0, 4));
    const all = [now - 1, now, now + 1].map((y) => toIso(y, month, day));
    const allowed = all.filter((d) => (!min || d >= min) && (!max || d <= max));
    const gap = (d: string) => Math.abs(Date.parse(d) - Date.parse(today));
    return { iso: (allowed.length ? allowed : all).sort((a, b) => gap(a) - gap(b))[0] };
  }

  const y = year.length === 2 ? 2000 + Number(year) : Number(year);
  if (y < 1900) return { error: HELP };
  if (day > daysIn(y, month)) return { error: `${MONTHS[month - 1]} ${y} has ${daysIn(y, month)} days.` };
  return { iso: toIso(y, month, day) };
}
