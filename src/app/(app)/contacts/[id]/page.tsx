import { notFound, redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listOpeningDuesAction } from "@/backend/modules/opening/actions";
import { listRecordActivity } from "@/backend/database/audit";
import { getContact } from "@/backend/modules/contacts/service";
import { listFields } from "@/backend/modules/custom-fields/service";
import { contactBalanceAction, listCreditsAction, listPaymentsAction } from "@/backend/modules/payments/actions";
import { listSalesAction } from "@/backend/modules/sales/actions";
import { getSupplierSummaryAction, listPurchasesAction } from "@/backend/modules/purchases/actions";
import { ContactView } from "@/frontend/features/contacts/ContactView";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";

export const metadata = { title: "Contact" };

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");

  const manager = session.role !== "STAFF";

  const [contact, fields, activity, bills, summary, balance, sales, received, paid, old, theirs, ours] = await Promise.all([
    getContact(session.companyId, id),
    listFields(session.companyId, "CONTACT"),
    listRecordActivity(session.companyId, "Contact", id),
    // Staff may not open purchases, so they are not asked for.
    manager ? listPurchasesAction({ supplierId: id }) : null,
    manager ? getSupplierSummaryAction(id) : null,
    contactBalanceAction(id),
    listSalesAction({ contactId: id }),
    listPaymentsAction({ direction: "RECEIVED", contactId: id }),
    // Staff only see money received.
    manager ? listPaymentsAction({ direction: "PAID", contactId: id }) : null,
    listOpeningDuesAction({ contactId: id }),
    listCreditsAction({ contactId: id, side: "RECEIVED" }),
    manager ? listCreditsAction({ contactId: id, side: "PAID" }) : null,
  ]);
  if (!contact) notFound();
  if (bills && !bills.ok) throw new Error(bills.error.message);
  if (summary && !summary.ok) throw new Error(summary.error.message);
  if (!balance.ok) throw new Error(balance.error.message);
  if (!sales.ok) throw new Error(sales.error.message);
  if (!received.ok) throw new Error(received.error.message);
  if (paid && !paid.ok) throw new Error(paid.error.message);
  if (!old.ok) throw new Error(old.error.message);
  if (!theirs.ok) throw new Error(theirs.error.message);
  if (ours && !ours.ok) throw new Error(ours.error.message);

  return (
    <ContactView
      contact={contact}
      fields={toFieldDefs(fields)}
      activity={activity}
      purchases={bills && summary && { bills: bills.data, summary: summary.data }}
      balance={balance.data}
      sales={sales.data}
      payments={[{ direction: "RECEIVED", list: received.data }, ...(paid ? [{ direction: "PAID" as const, list: paid.data }] : [])]}
      canManage={manager}
      oldBalances={old.data}
      credits={[...theirs.data.map((c) => ({ ...c, side: "RECEIVED" as const })), ...(ours?.data.map((c) => ({ ...c, side: "PAID" as const })) ?? [])]}
    />
  );
}
