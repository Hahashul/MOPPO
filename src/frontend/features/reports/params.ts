import type { ReportId } from "@/backend/modules/reports/schema";

// The screen's URL (from, to, contact, cancelled, q, status, zero, side, page) becomes the service's input.
// One function for the screens, the CSV download and the print view.

export type Query = Record<string, string | undefined>;

const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ""));

export function toInput(report: ReportId, sp: Query, page?: number): Record<string, unknown> {
  const range = { from: sp.from, to: sp.to };
  switch (report) {
    case "sales-register":
    case "purchase-register":
      return clean({ ...range, contactId: sp.contact, includeCancelled: sp.cancelled === "0" ? false : true, page });
    case "gst-summary":
      return clean(range);
    case "receivables":
    case "payables":
      return clean({ contactId: sp.contact, page });
    case "statement":
      return clean({ ...range, contactId: sp.contact, side: sp.side, page });
    case "stock-valuation":
      return clean({ q: sp.q, status: sp.status, includeZero: sp.zero === "1" ? true : undefined, kindId: sp.kind, page });
    case "stock-movement":
      return clean({ ...range, q: sp.q, itemId: sp.item, page });
    case "low-stock":
      return clean({ q: sp.q, page });
    case "production":
      return clean({ ...range, outputItemId: sp.item, page });
  }
}

/** The filters of a screen as a query string for the CSV and print links: no page, no tab. */
export function filterQuery(sp: Query): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (v && k !== "page" && k !== "tab") q.set(k, v);
  return q.toString();
}

/** The URL's search params with repeated keys reduced to the first value. */
export function queryOf(sp: Record<string, string | string[] | undefined>): Query {
  return Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
}
