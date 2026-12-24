import { notFound, redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listRecordActivity } from "@/backend/database/audit";
import { getContact } from "@/backend/modules/contacts/service";
import { listFields } from "@/backend/modules/custom-fields/service";
import { contactBalanceAction } from "@/backend/modules/payments/actions";
import { getSupplierSummaryAction, listPurchasesAction } from "@/backend/modules/purchases/actions";
import { ContactView } from "@/frontend/features/contacts/ContactView";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");

  const manager = session.role !== "STAFF";

  const [contact, fields, activity, bills, summary, balance] = await Promise.all([
    getContact(session.companyId, id),
    listFields(session.companyId, "CONTACT"),
    listRecordActivity(session.companyId, "Contact", id),
    // Staff may not open purchases, so they are not asked for.
    manager ? listPurchasesAction({ supplierId: id }) : null,
    manager ? getSupplierSummaryAction(id) : null,
    contactBalanceAction(id),
  ]);
  if (!contact) notFound();
  if (bills && !bills.ok) throw new Error(bills.error.message);
  if (summary && !summary.ok) throw new Error(summary.error.message);
  if (!balance.ok) throw new Error(balance.error.message);

  return (
    <ContactView
      contact={contact}
      fields={toFieldDefs(fields)}
      activity={activity}
      purchases={bills && summary && { bills: bills.data, summary: summary.data }}
      balance={balance.data}
      canManage={manager}
    />
  );
}
