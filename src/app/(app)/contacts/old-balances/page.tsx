import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { OldBalanceEntry } from "@/frontend/features/opening/OldBalanceEntry";
import { managerOnly } from "../../purchases/manager-only";

export const metadata = { title: "Old balances" };

export default async function OldBalancesPage({ searchParams }: { searchParams: Promise<{ contact?: string; direction?: string }> }) {
  await managerOnly();
  const session = await getSession();
  if (!session) redirect("/login");
  const sp = await searchParams;
  const contact = sp.contact ? await getContact(session.companyId, sp.contact) : null;
  const direction = contact ? (contact.type === "SUPPLIER" || (contact.type === "BOTH" && sp.direction === "PAID") ? "PAID" : "RECEIVED") : sp.direction === "PAID" ? "PAID" : "RECEIVED";

  return <OldBalanceEntry key={`${contact?.id}-${direction}`} direction={direction} contact={contact && { id: contact.id, name: contact.name }} />;
}
