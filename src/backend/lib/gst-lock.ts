import { todayIst } from "@/backend/modules/payments/schema";

// Closed GST months (FIX_PLAN D1 to D3): an invoice dated in one can't be issued,
// edited or cancelled. A month closes by itself after the 10th of the next month;
// an owner or admin can close it sooner with "GST filed up to" (YYYY-MM).

type Company = { settings?: unknown };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The last day of month `month` (1 to 12; 0 and below run into earlier years). */
const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

/** The saved "GST filed up to" month, "" when there is none. */
export function filedUpTo(company: Company): string {
  const v = (company.settings as Record<string, unknown> | null)?.gstFiledUpTo;
  return typeof v === "string" && /^\d{4}-\d{2}$/.test(v) ? v : "";
}

/** The last day closed by the calendar alone, for `today` (India date). */
function autoClosed(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  return monthEnd(y, d >= 11 ? m - 1 : m - 2);
}

/** The last closed day (YYYY-MM-DD): the later of the automatic date and "GST filed up to". */
export function closedUpTo(company: Company, today: string = todayIst()): string {
  const auto = autoClosed(today);
  const filed = filedUpTo(company);
  if (!filed) return auto;
  const [y, m] = filed.split("-").map(Number);
  const manual = monthEnd(y, m);
  return manual > auto ? manual : auto;
}

/** Why a document dated `date` can't be changed, as one sentence; null while its month is open. */
export function closedReason(company: Company, date: string, today: string = todayIst()): string | null {
  if (date > closedUpTo(company, today)) return null;
  const [y, m] = date.split("-").map(Number);
  if (date <= autoClosed(today)) {
    const on = new Date(Date.UTC(y, m, 10)); // the 10th of the month after
    const year = on.getUTCFullYear() === Number(today.slice(0, 4)) ? "" : ` ${on.getUTCFullYear()}`;
    return `GST month closed on 10 ${MONTHS[on.getUTCMonth()]}${year}.`;
  }
  const [fy, fm] = filedUpTo(company).split("-").map(Number);
  return `GST is filed up to ${MONTHS[fm - 1]} ${fy}, so that month is closed.`;
}
