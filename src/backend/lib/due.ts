/** Days after the invoice date that an invoice without a due date of its own falls due. */
export const DEFAULT_DUE_DAYS = 30;

/**
 * The day an invoice falls due (YYYY-MM-DD): its own due date when it has one,
 * else the invoice date plus 30 days. Nothing is stored for the fallback.
 */
export function dueDayOf(invoiceDate: string, dueDate: string | null): string {
  if (dueDate) return dueDate;
  const d = new Date(`${invoiceDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + DEFAULT_DUE_DAYS);
  return d.toISOString().slice(0, 10);
}

/**
 * Overdue: money still owed after the due day. `today` is the India date (YYYY-MM-DD).
 * On the due day itself it is not overdue yet.
 */
export function isOverdue(i: { dueDay: string; open: boolean; today: string }): boolean {
  return i.open && i.dueDay < i.today;
}
