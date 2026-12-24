// One list, in page and Tab order. `roles` decides what is shown; it is not the lock:
// every loader also passes authorize. An owner's "Work" view uses the ADMIN list.
import type { Role } from "@prisma/client";
import type { CardDef, DashboardView } from "./schema";

export const CARDS: CardDef[] = [
  { id: "overdue", title: "Overdue", place: "figure", roles: ["OWNER", "ADMIN"] },
  { id: "sales", title: "Sales", place: "figure", roles: ["OWNER"] },
  { id: "collected", title: "Collected", place: "figure", roles: ["OWNER"] },
  { id: "gross-profit", title: "Gross profit", place: "figure", roles: ["OWNER"] },
  { id: "bills-to-pay", title: "Bills to pay", place: "figure", roles: ["ADMIN"] },
  { id: "draft-invoices", title: "Draft invoices", place: "figure", roles: ["ADMIN"] },
  { id: "my-invoices", title: "My invoices", place: "figure", roles: ["STAFF"] },
  { id: "my-drafts", title: "My drafts", place: "figure", roles: ["STAFF"] },
  { id: "orders-to-finish", title: "Orders to finish", place: "figure", roles: ["ADMIN", "STAFF"] },
  { id: "sales-collections", title: "Sales and collections", place: "main", roles: ["OWNER", "ADMIN"] },
  { id: "my-recent", title: "My recent invoices", place: "main", roles: ["STAFF"] },
  { id: "top-customers", title: "Top customers", place: "side", roles: ["OWNER"] },
  { id: "low-stock", title: "Low stock", place: "side", roles: ["ADMIN", "STAFF"] },
  { id: "receive-pay", title: "To receive and to pay", place: "lower", roles: ["OWNER"] },
  { id: "stock-value", title: "Stock value", place: "lower", roles: ["OWNER"] },
  { id: "chase", title: "Invoices to chase", place: "lower", roles: ["ADMIN"] },
];

/** The cards for a person. Only an owner can switch, and only to the admin's list. */
export function cardsFor(role: Role, view: DashboardView): CardDef[] {
  const as: Role = role === "OWNER" && view === "work" ? "ADMIN" : role;
  return CARDS.filter((c) => c.roles.includes(as));
}
