import { authorize, canSeeCosts, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { Refusal } from "@/backend/lib/result";
import { runService } from "@/backend/lib/service-run";
import { contactMatches } from "@/backend/modules/contacts/service";
import { itemMatches } from "@/backend/modules/items/service";
import { paymentMatches } from "@/backend/modules/payments/service";
import { purchaseMatches } from "@/backend/modules/purchases/service";
import { saleMatches } from "@/backend/modules/sales/service";
import { searchInput, type SearchError, type SearchGroup, type SearchResponse, type SearchRow } from "./schema";

const ROWS = 5;
const CONTACT_TYPES = { CUSTOMER: "Customer", SUPPLIER: "Supplier", BOTH: "Customer and supplier" } as const;

const errors: { busy: SearchError; retry: SearchError } = {
  busy: { code: "RETRY", message: "The system was busy. Try the search again." },
  retry: { code: "RETRY", message: "The connection dropped. Try the search again." },
};

const day = (d: Date) => d.toISOString().slice(0, 10);
const plain = (id: string, title: string, detail: string | null): SearchRow => ({ id, title, detail, date: null, amount: null, status: null });

/** The same rule the list uses, so search follows it without a change here. */
async function mayOpen(ctx: Ctx, action: Action) {
  try {
    await authorize(ctx, action);
    return true;
  } catch (e) {
    if (e instanceof Refusal) return false;
    throw e;
  }
}

/** Read only. Each group selects only what a result row shows: no cost, tax ID, phone or email. */
export function search(ctx: Ctx, input: unknown): Promise<SearchResponse> {
  const parsed = searchInput.safeParse(input);
  // Any member may search; each group then has its own rule.
  return runService(ctx, "company.read", errors, async (ctx, client, role) => {
    if (!parsed.success) return { groups: [] };
    const q = parsed.data;
    const take = ROWS + 1; // one more than shown, to know there is more
    const [sales, purchases, payments] = await Promise.all([mayOpen(ctx, "sale.read"), mayOpen(ctx, "purchase.read"), mayOpen(ctx, "payment.read")]);

    const found = await Promise.all([
      client.contact
        .findMany({ where: { isActive: true, OR: contactMatches(q) }, orderBy: [{ name: "asc" }, { id: "asc" }], take, select: { id: true, name: true, type: true } })
        .then((rows) => ({ type: "contact" as const, rows: rows.map((r) => plain(r.id, r.name, CONTACT_TYPES[r.type])) })),
      client.item
        .findMany({ where: { isActive: true, OR: itemMatches(q) }, orderBy: [{ name: "asc" }, { id: "asc" }], take, select: { id: true, name: true, sku: true } })
        .then((rows) => ({ type: "item" as const, rows: rows.map((r) => plain(r.id, r.name, r.sku)) })),
      sales
        ? client.sale
            .findMany({
              where: { OR: saleMatches(q) }, orderBy: [{ invoiceDate: "desc" }, { id: "desc" }], take,
              select: { id: true, number: true, buyerName: true, invoiceDate: true, total: true, status: true },
            })
            .then((rows) => ({
              type: "sale" as const,
              rows: rows.map((r) => ({ id: r.id, title: r.number ?? "Draft", detail: r.buyerName, date: day(r.invoiceDate), amount: r.total.toString(), status: r.status })),
            }))
        : null,
      purchases
        ? client.purchase
            .findMany({
              where: { OR: purchaseMatches(q) }, orderBy: [{ billDate: "desc" }, { id: "desc" }], take,
              select: { id: true, number: true, billNo: true, supplierName: true, billDate: true, total: true, status: true },
            })
            .then((rows) => ({
              type: "purchase" as const,
              rows: rows.map((r) => ({
                id: r.id, title: r.number ?? "Draft", detail: [r.supplierName, r.billNo].filter(Boolean).join(", "),
                date: day(r.billDate), amount: r.total.toString(), status: r.status,
              })),
            }))
        : null,
      payments
        ? client.payment
            .findMany({
              // As the Payments list: without the right to see costs, money from customers only.
              where: { OR: paymentMatches(q), ...(canSeeCosts(role) ? {} : { direction: "RECEIVED" as const }) },
              orderBy: [{ paidOn: "desc" }, { number: "desc" }, { id: "desc" }], take,
              select: { id: true, number: true, contactName: true, paidOn: true, amount: true, status: true },
            })
            .then((rows) => ({
              type: "payment" as const,
              rows: rows.map((r) => ({ id: r.id, title: r.number, detail: r.contactName, date: day(r.paidOn), amount: r.amount.toString(), status: r.status })),
            }))
        : null,
    ]);

    const groups: SearchGroup[] = found.flatMap((g) => (g && g.rows.length ? [{ type: g.type, more: g.rows.length > ROWS, rows: g.rows.slice(0, ROWS) }] : []));
    return { groups };
  });
}
