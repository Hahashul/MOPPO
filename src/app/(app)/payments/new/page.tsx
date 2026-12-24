import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { PaymentForm } from "@/frontend/features/payments/PaymentForm";
import { indiaToday } from "@/frontend/features/stock/format";

type SearchParams = Promise<{ direction?: string; contact?: string; document?: string }>;

export const metadata = { title: "Record payment" };

export default async function NewPaymentPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");

  const direction = sp.direction === "paid" ? "PAID" : "RECEIVED";
  if (direction === "PAID" && session.role === "STAFF") redirect("/payments");
  const contact = sp.contact ? await getContact(session.companyId, sp.contact) : null;

  return (
    <PaymentForm
      direction={direction}
      today={indiaToday()}
      contact={contact && { id: contact.id, name: contact.name }}
      documentId={contact && sp.document ? sp.document : null}
    />
  );
}
